/**
 * GiftDrop — MV3 module service worker.
 *
 * Responsibilities:
 *  - message router for the dashboard and injected claim scripts
 *  - chrome.alarms scheduler for Auto-Scan and claim watchdogs
 *  - dashboard tab lifecycle (action click, install, notification click)
 *  - settings / platforms / profile mutations
 *  - wiring scanner + claim manager together
 */

import {
  PLATFORM_IDS,
  PLATFORMS,
  DEFAULT_SETTINGS,
  DEFAULT_SCANNER_STATE,
  DEFAULT_CLAIM_QUEUE,
  DEFAULT_PROFILE,
  ALARM_NAMES,
  OPEN_SCAN_THROTTLE_MS,
  cleanDisplayName,
  sanitizeSettings,
  sanitizePlatforms,
  sanitizeProfile,
  sanitizeScannerState,
  sanitizeClaimQueue,
  isPlatformId,
} from '../shared/constants.js';
import {
  initializeStorage,
  transaction,
  getFullState,
  getSettings,
  getPlatforms,
  broadcast,
  clone,
} from '../shared/storage.js';
import { mergeDemoLibrary } from '../shared/demo-data.js';
import { checkAllAuth } from './auth-checker.js';
import {
  scanNow,
  isScanActive,
  reconcileScannerState,
  computeNextScanAt,
} from './scanner.js';
import * as claimManager from './claim-manager.js';

const DASHBOARD_PATH = 'dashboard/index.html';
let initPromise = null;
let pendingRescanTrigger = null;

// ---------------------------------------------------------------------------
// Profile (chrome.identity, local fallback)
// ---------------------------------------------------------------------------

function humanizeEmailLocal(email) {
  const local = String(email || '').split('@')[0] || '';
  const words = local
    .replace(/[._\-+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return cleanDisplayName(words.join(' ')) || DEFAULT_PROFILE.displayName;
}

function readChromeProfile() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(info && typeof info === 'object' ? info : null);
    };
    const timer = setTimeout(() => finish(null), 1600);
    try {
      const maybe = chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' }, (info) => {
        finish(info || null);
      });
      if (maybe && typeof maybe.then === 'function') {
        maybe.then((info) => finish(info || null)).catch(() => finish(null));
      } else if (maybe && typeof maybe === 'object' && 'email' in maybe) {
        finish(maybe);
      }
    } catch {
      finish(null);
    }
  });
}

/**
 * Sync the Chrome profile into storage. If the user customised their display
 * name we keep that name (source: 'custom') and only fill in the email. If the
 * browser has no signed-in profile, the editable local fallback remains.
 */
async function refreshChromeProfile({ force = false } = {}) {
  const info = await readChromeProfile();
  const email = typeof info?.email === 'string' ? info.email.trim().slice(0, 180) : '';
  if (!email || typeof info?.id === 'string' && info.id === '') return null;
  const chromeName = cleanDisplayName(info?.displayName) || humanizeEmailLocal(email);
  let changed = false;

  await transaction((data) => {
    const current = sanitizeProfile(data.userProfile);
    const now = Date.now();
    if (current.source === 'custom' && !force) {
      if (current.email === email) return {};
      changed = true;
      return { userProfile: { ...current, email } };
    }
    const next = {
      displayName: chromeName || current.displayName || DEFAULT_PROFILE.displayName,
      email,
      source: 'chrome',
      updatedAt: now,
    };
    if (
      current.displayName === next.displayName &&
      current.email === next.email &&
      current.source === 'chrome'
    ) {
      return {};
    }
    changed = true;
    return { userProfile: next };
  });

  if (changed) broadcast('profile_updated', {});
  return true;
}

async function handleUpdateProfile(payload = {}) {
  if (payload && payload.resetToChrome === true) {
    const info = await readChromeProfile();
    const email = typeof info?.email === 'string' ? info.email.trim().slice(0, 180) : '';
    if (email) {
      await refreshChromeProfile({ force: true });
      return { ok: true, source: 'chrome' };
    }
    await transaction((data) => {
      const current = sanitizeProfile(data.userProfile);
      return {
        userProfile: {
          ...current,
          displayName: DEFAULT_PROFILE.displayName,
          email: '',
          source: 'local',
          updatedAt: Date.now(),
        },
      };
    });
    broadcast('profile_updated', {});
    return { ok: true, source: 'local' };
  }

  const name = cleanDisplayName(payload?.displayName);
  if (!name) {
    return { ok: false, error: 'invalid_name', message: 'Display name cannot be empty.' };
  }
  await transaction((data) => {
    const current = sanitizeProfile(data.userProfile);
    return {
      userProfile: {
        ...current,
        displayName: name,
        source: 'custom',
        updatedAt: Date.now(),
      },
    };
  });
  broadcast('profile_updated', {});
  return { ok: true, source: 'custom' };
}

// ---------------------------------------------------------------------------
// Optional host permissions overview + auth
// ---------------------------------------------------------------------------

async function permissionsOverview() {
  const overview = {};
  for (const id of PLATFORM_IDS) {
    const optionalOrigins = [...(PLATFORMS[id]?.optionalOrigins || [])];
    const missingOrigins = [];
    for (const origin of optionalOrigins) {
      try {
        const granted = await chrome.permissions.contains({ origins: [origin] });
        if (!granted) missingOrigins.push(origin);
      } catch {
        missingOrigins.push(origin);
      }
    }
    overview[id] = {
      optionalOrigins,
      missingOrigins,
      granted: missingOrigins.length === 0,
    };
  }
  return overview;
}

async function handleCheckAuth(platformIds = null) {
  const ids = Array.isArray(platformIds) && platformIds.length
    ? platformIds.filter((id) => isPlatformId(id))
    : PLATFORM_IDS;
  const auth = await checkAllAuth(ids);
  return { ok: true, auth };
}

async function getStateResponse() {
  const state = await getFullState();
  const auth = await checkAllAuth(PLATFORM_IDS);
  const permissions = await permissionsOverview();
  return {
    ok: true,
    ...state,
    auth,
    permissions,
    now: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Auto-scan alarm scheduling
// ---------------------------------------------------------------------------

async function armAutoScanAlarm(when) {
  try {
    if (!when) {
      await chrome.alarms.clear(ALARM_NAMES.autoScan);
    } else {
      await chrome.alarms.create(ALARM_NAMES.autoScan, {
        when: Math.max(Date.now() + 1000, Number(when) || Date.now() + 1000),
      });
    }
  } catch {
    // Ignore alarm API hiccups; opening the dashboard still triggers on_open mode.
  }
}

/**
 * Configure nextScanAt + the chrome.alarms entry.
 * @param {{recompute?: boolean}} options recompute=true derives the next scan
 *   from lastScanAt / interval (used when toggles or interval change);
 *   recompute=false just arms the alarm from the nextScanAt stored by a scan.
 */
async function configureAutoScan({ recompute = true } = {}) {
  const state = await getFullState();
  if (!state.settings.autoScan) {
    await armAutoScanAlarm(0);
    if (state.scannerState.nextScanAt !== 0) {
      await transaction((data) => {
        const settings = sanitizeSettings(data.settings);
        if (settings.autoScan) return {};
        const scanner = sanitizeScannerState(data.scannerState);
        if (scanner.nextScanAt === 0) return {};
        return { scannerState: { ...scanner, nextScanAt: 0 } };
      });
    }
    return 0;
  }
  if (state.scannerState.isScanning) return state.scannerState.nextScanAt;

  let next = state.scannerState.nextScanAt;
  if (recompute || !next) {
    const now = Date.now();
    const base = state.scannerState.lastScanAt || now;
    const candidate = base + state.settings.scanIntervalHours * 60 * 60 * 1000;
    next = candidate > now + 5000 ? candidate : now + 5000;
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const scanner = sanitizeScannerState(data.scannerState);
      if (!settings.autoScan || scanner.isScanning) return {};
      if (scanner.nextScanAt === next) return {};
      return { scannerState: { ...scanner, nextScanAt: next } };
    });
    // Re-read in case the transaction skipped because scan state changed.
    const after = await getFullState();
    if (after.scannerState.isScanning || !after.settings.autoScan) return after.scannerState.nextScanAt;
    next = after.scannerState.nextScanAt || next;
  }
  await armAutoScanAlarm(next);
  return next;
}

// ---------------------------------------------------------------------------
// Scanner orchestration
// ---------------------------------------------------------------------------

async function runScanAndFollowUp(trigger) {
  let result;
  try {
    result = await scanNow({ trigger });
  } catch (error) {
    result = {
      ok: false,
      status: 'error',
      code: 'scan_failed',
      errors: [{ platform: 'scanner', message: String(error?.message || 'Scan failed') }],
    };
  }

  try {
    await configureAutoScan({ recompute: false });
  } catch {
    // Non-fatal scheduling issue.
  }
  try {
    const state = await getFullState();
    if (state.settings.autoClaim && result && result.ok) {
      await claimManager.enqueueAutoClaims();
    } else {
      await claimManager.armFromState();
    }
  } catch {
    // Claim queue scheduling is best-effort; storage listeners still update UI.
  }

  if (pendingRescanTrigger) {
    const nextTrigger = pendingRescanTrigger;
    pendingRescanTrigger = null;
    setTimeout(() => {
      runScanAndFollowUp(nextTrigger).catch(() => {});
    }, 40);
  }
  return result;
}

async function handleDashboardOpened() {
  // Refresh the local Chrome profile without blocking the scan decision.
  refreshChromeProfile().catch(() => {});
  const state = await getFullState();
  const now = Date.now();
  const settings = state.settings;
  if (settings.runMode !== 'on_open' || !settings.autoScan || isScanActive()) {
    return { ok: true, willScan: false };
  }
  const scanner = state.scannerState;
  const modeMismatch = scanner.demoMode !== settings.demoMode;
  const stale = !scanner.lastScanAt || now - scanner.lastScanAt > OPEN_SCAN_THROTTLE_MS;
  if (!modeMismatch && !stale) {
    return { ok: true, willScan: false };
  }
  // Do not await the network scan: let the dashboard render its cached cards
  // immediately while the scanner's isScanning flag drives the animation.
  runScanAndFollowUp('on_open').catch(() => {});
  return { ok: true, willScan: true };
}

async function handleAutoScanAlarm() {
  const state = await getFullState();
  if (!state.settings.autoScan) {
    await configureAutoScan({ recompute: false });
    return;
  }
  if (isScanActive()) return;
  await runScanAndFollowUp('alarm');
}

// ---------------------------------------------------------------------------
// Settings / platforms
// ---------------------------------------------------------------------------

function modeSwitchPatch(data, nextSettings, now) {
  const oldSettings = sanitizeSettings(data.settings);
  const caches = data.modeCaches && typeof data.modeCaches === 'object' ? { ...data.modeCaches } : {};
  const oldKey = oldSettings.demoMode ? 'demo' : 'live';
  caches[oldKey] = {
    games: Array.isArray(data.games) ? data.games : [],
    history: Array.isArray(data.history) ? data.history : [],
  };

  let games = [];
  let history = [];
  if (nextSettings.demoMode) {
    const cached = caches.demo && typeof caches.demo === 'object' ? caches.demo : {};
    const merged = mergeDemoLibrary({
      existing: Array.isArray(cached.games) ? cached.games : [],
      history: Array.isArray(cached.history) ? cached.history : [],
      active: null,
      now,
    });
    games = merged.games;
    history = merged.history;
  } else {
    const cached = caches.live && typeof caches.live === 'object' ? caches.live : {};
    games = Array.isArray(cached.games) ? cached.games.filter((g) => g && g.demo !== true) : [];
    history = Array.isArray(cached.history) ? cached.history.filter((h) => h && h.demo !== true) : [];
  }

  return {
    settings: nextSettings,
    modeCaches: caches,
    games,
    history,
    claimQueue: clone(DEFAULT_CLAIM_QUEUE),
    scannerState: {
      ...clone(DEFAULT_SCANNER_STATE),
      demoMode: nextSettings.demoMode,
      lastScanStatus: 'idle',
    },
  };
}

async function handleUpdateSettings(patch = {}) {
  if (!patch || typeof patch !== 'object') {
    return { ok: false, error: 'invalid_request', message: 'No settings supplied.' };
  }
  const state = await getFullState();
  const oldSettings = state.settings;
  const nextSettings = sanitizeSettings({ ...oldSettings, ...patch });
  const modeChanged = nextSettings.demoMode !== oldSettings.demoMode;

  if (modeChanged && isScanActive()) {
    return {
      ok: false,
      error: 'scan_in_progress',
      message: 'Wait for the current scan to finish before switching between demo and live mode.',
    };
  }

  if (modeChanged) {
    await claimManager.cancelAllClaims({ reason: 'mode_switch' });
    const now = Date.now();
    await transaction((data) => modeSwitchPatch(data, nextSettings, now));
    broadcast('mode_switched', { demoMode: nextSettings.demoMode });
    await configureAutoScan({ recompute: true });
    if (nextSettings.autoScan) {
      // Refresh the newly selected library shortly after the UI has painted.
      setTimeout(() => {
        runScanAndFollowUp('mode_switch').catch(() => {});
      }, 25);
    } else {
      await claimManager.armFromState();
    }
    return { ok: true, modeChanged: true, demoMode: nextSettings.demoMode };
  }

  // No mode change.
  let autoWorkCancelled = false;
  if (oldSettings.autoClaim && !nextSettings.autoClaim) {
    await claimManager.cancelAutoWork({ all: true, reason: 'auto_claim_off' });
    autoWorkCancelled = true;
  }

  await transaction((data) => {
    const latest = sanitizeSettings(data.settings);
    // Preserve the demoMode we validated above even if a racing message tried
    // to change it; other fields merge on top of the latest values.
    return { settings: sanitizeSettings({ ...latest, ...nextSettings, demoMode: latest.demoMode }) };
  });

  if (!oldSettings.autoClaim && nextSettings.autoClaim) {
    await claimManager.enqueueAutoClaims();
  } else if (!autoWorkCancelled) {
    await claimManager.armFromState();
  }

  if (
    oldSettings.autoScan !== nextSettings.autoScan ||
    oldSettings.scanIntervalHours !== nextSettings.scanIntervalHours
  ) {
    await configureAutoScan({ recompute: true });
  }

  return { ok: true, modeChanged: false };
}

async function handleUpdatePlatforms(input = {}) {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'invalid_request', message: 'No platform toggles supplied.' };
  }
  const before = await getPlatforms();
  const mergedInput = {};
  for (const id of PLATFORM_IDS) {
    mergedInput[id] = input[id] && typeof input[id] === 'object'
      ? { enabled: input[id].enabled !== false }
      : { enabled: before[id].enabled };
  }
  const next = sanitizePlatforms(mergedInput);
  const newlyEnabled = PLATFORM_IDS.filter((id) => next[id].enabled && !before[id].enabled);
  const newlyDisabled = PLATFORM_IDS.filter((id) => !next[id].enabled && before[id].enabled);

  await transaction(() => ({ platforms: next }));

  // OFF = hide & stop: cancel that platform's queued/active automatic claim.
  for (const platform of newlyDisabled) {
    await claimManager.cancelAutoWork({ platform, reason: 'platform_disabled' });
  }
  if (!newlyDisabled.length) await claimManager.armFromState();

  let scanTriggered = false;
  if (newlyEnabled.length) {
    if (isScanActive()) {
      pendingRescanTrigger = 'platform';
    } else {
      scanTriggered = true;
      runScanAndFollowUp('platform').catch(() => {});
    }
  }

  broadcast('platforms_updated', { newlyEnabled, newlyDisabled });
  return { ok: true, newlyEnabled, newlyDisabled, scanTriggered };
}

// ---------------------------------------------------------------------------
// Bootstrap + alarms
// ---------------------------------------------------------------------------

async function bootstrap() {
  await initializeStorage();
  await refreshChromeProfile().catch(() => {});
  await reconcileScannerState();
  await claimManager.ensureClaimManagerReady();
  await configureAutoScan({ recompute: true });
}

function initialize() {
  if (!initPromise) {
    initPromise = bootstrap().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

// ---------------------------------------------------------------------------
// Dashboard tab + notifications
// ---------------------------------------------------------------------------

async function openDashboard() {
  const url = chrome.runtime.getURL(DASHBOARD_PATH);
  try {
    const tabs = await chrome.tabs.query({});
    const existing =
      tabs.find((tab) => typeof tab.url === 'string' && tab.url.startsWith(url)) ||
      tabs.find((tab) => typeof tab.pendingUrl === 'string' && tab.pendingUrl.startsWith(url));
    if (existing && Number.isInteger(existing.id)) {
      await chrome.tabs.update(existing.id, { active: true });
      if (Number.isInteger(existing.windowId)) {
        await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      return existing.id;
    }
    const created = await chrome.tabs.create({ url, active: true });
    return created.id;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Message router
// ---------------------------------------------------------------------------

async function handleMessage(message, sender) {
  const type = message.type;

  // Messages from injected content scripts (must come from a tab).
  if (type === 'GD_CLAIM_PROGRESS') {
    return claimManager.handleClaimProgress(message.payload, sender);
  }
  if (type === 'GD_CLAIM_RESULT') {
    return claimManager.handleClaimResult(message.payload, sender);
  }
  if (type === 'GD_FALLBACK_CLEARED') {
    return claimManager.handleFallbackCleared(message.payload, sender);
  }

  await initialize();

  switch (type) {
    case 'GET_STATE':
      refreshChromeProfile().catch(() => {});
      return getStateResponse();

    case 'UPDATE_SETTINGS':
      return handleUpdateSettings(message.payload);

    case 'UPDATE_PLATFORMS':
      return handleUpdatePlatforms(message.payload);

    case 'UPDATE_PROFILE':
      return handleUpdateProfile(message.payload);

    case 'SCAN_NOW': {
      if (isScanActive()) {
        return {
          ok: false,
          code: 'scan_in_progress',
          status: 'scanning',
          message: 'A scan is already running.',
        };
      }
      return runScanAndFollowUp('manual');
    }

    case 'CLAIM_GAME':
      return claimManager.handleClaimGame(message.payload?.gameId);

    case 'RESUME_CLAIM':
      return claimManager.handleResumeClaim(message.payload?.gameId);

    case 'SKIP_GAME':
      return claimManager.skipGame(message.payload?.gameId);

    case 'RESTORE_GAME':
      return claimManager.restoreGame(message.payload?.gameId);

    case 'CHECK_AUTH':
      return handleCheckAuth(message.payload?.platforms || null);

    case 'DASHBOARD_OPENED':
      return handleDashboardOpened();

    case 'OPEN_DASHBOARD':
      return { ok: true, tabId: await openDashboard() };

    case 'GET_PERMISSIONS':
      return { ok: true, permissions: await permissionsOverview() };

    default:
      return { ok: false, error: 'unknown_message', message: `Unknown message type: ${String(type)}` };
  }
}

// ---------------------------------------------------------------------------
// Event listeners (registered synchronously at module load)
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener((details) => {
  initialize()
    .then(async () => {
      await configureAutoScan({ recompute: true });
      if (
        details &&
        details.reason === 'install' &&
        !isScanActive()
      ) {
        const state = await getFullState();
        if (state.settings.autoScan && state.settings.runMode === 'browser_startup') {
          runScanAndFollowUp('startup').catch(() => {});
        }
      }
    })
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  initialize()
    .then(async () => {
      const state = await getFullState();
      if (state.settings.autoScan && state.settings.runMode === 'browser_startup' && !isScanActive()) {
        runScanAndFollowUp('browser_startup').catch(() => {});
      }
    })
    .catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm || !alarm.name) return;
  initialize()
    .then(async () => {
      if (alarm.name === ALARM_NAMES.autoScan) {
        await handleAutoScanAlarm();
      } else if (alarm.name === ALARM_NAMES.claimNudge) {
        await claimManager.handleClaimAlarm();
      }
    })
    .catch(() => {});
});

chrome.action.onClicked.addListener(() => {
  openDashboard().catch(() => {});
});

chrome.notifications.onClicked.addListener((notificationId) => {
  if (typeof notificationId !== 'string' || !notificationId.startsWith('giftdrop-')) return;
  try {
    chrome.notifications.clear(notificationId);
  } catch {
    // Ignore.
  }
  openDashboard().catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  initialize()
    .then(() => claimManager.handleTabRemoved(tabId))
    .catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo || changeInfo.status !== 'complete') return;
  initialize()
    .then(() => claimManager.handleTabUpdated(tabId, changeInfo, tab))
    .catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;
  if (message.type === 'GD_BROADCAST') return false;
  initialize()
    .then(() => handleMessage(message, sender))
    .then((response) => {
      try {
        sendResponse(response);
      } catch {
        // Port closed before reply; harmless.
      }
    })
    .catch((error) => {
      try {
        sendResponse({
          ok: false,
          error: 'internal_error',
          message: String(error?.message || error || 'Unexpected error'),
        });
      } catch {
        // Port already closed.
      }
    });
  return true;
});