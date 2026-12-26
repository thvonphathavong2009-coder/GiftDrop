/**
 * GiftDrop — claim engine, auto-claim queue and storefront tab lifecycle.
 *
 * Design goals
 *  - One claim at a time. Manual claims pre-empt / cancel automatic work.
 *  - Every claim runs in a real Chrome tab so the user can see and finish it.
 *  - Content scripts do the in-page clicks via the shared hybrid engine; this
 *    module injects them, watches tabs, and applies safe fallbacks.
 *  - Auto-claim items wait 6–12s between each other (demo mode is faster and
 *    never opens real tabs).
 *  - The queue is persisted so it survives service-worker suspension, with
 *    chrome.alarms as a wake-up safety net.
 */

import {
  PLATFORMS,
  PLATFORM_IDS,
  CLAIM_REASONS,
  CLAIM_TIMING,
  ALARM_NAMES,
  isAllowedClaimUrl,
  getOptionalOrigins,
  sanitizeSettings,
  sanitizePlatforms,
  sanitizeClaimQueue,
  claimReasonMeta,
  formatMoney,
} from '../shared/constants.js';
import {
  getFullState,
  transaction,
  broadcast,
} from '../shared/storage.js';

const MAX_REENGAGE = 3;
// Platforms whose claim flow can live inside an embedded storefront iframe.
const ALL_FRAMES_PLATFORMS = new Set(['epic', 'xbox']);
// Cross-origin checkout / buy-box frames are often created only after the
// storefront's first CTA is clicked. Re-inject into every frame and re-send
// GD_CLAIM_START a few times while the claim is active so such a late frame
// picks up the same run (already-running frames ignore the duplicate start).
const FRAME_REFRESH_DELAYS_MS = [900, 1900, 3200, 4800, 6800];
let frameRefreshTimers = [];
const ENGINE_FILES = {
  epic: ['content-scripts/claim-engine.js', 'content-scripts/epic.js'],
  steam: ['content-scripts/claim-engine.js', 'content-scripts/steam.js'],
  xbox: ['content-scripts/claim-engine.js', 'content-scripts/xbox.js'],
  gog: ['content-scripts/claim-engine.js', 'content-scripts/gog.js'],
};

// ---------------------------------------------------------------------------
// Small concurrency helpers
// ---------------------------------------------------------------------------

let lockChain = Promise.resolve();

/** Serialises every claim-state transition (never held across page loads). */
function withLock(task) {
  const run = lockChain.then(task, task);
  lockChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

let queueTimer = null;
let readyPromise = null;

function randomDelay(settings, demo = false) {
  const min = demo ? CLAIM_TIMING.demoDelayMinMs : CLAIM_TIMING.realDelayMinMs;
  const max = demo ? CLAIM_TIMING.demoDelayMaxMs : CLAIM_TIMING.realDelayMaxMs;
  return Math.round(min + Math.random() * Math.max(0, max - min));
}

function clearFrameRefreshes() {
  for (const timer of frameRefreshTimers) clearTimeout(timer);
  frameRefreshTimers = [];
}

function scheduleFrameRefreshes(job, tabId) {
  clearFrameRefreshes();
  if (!ALL_FRAMES_PLATFORMS.has(job.platform)) return;
  const files = ENGINE_FILES[job.platform];
  if (!files) return;
  for (const delay of FRAME_REFRESH_DELAYS_MS) {
    const timer = setTimeout(async () => {
      try {
        const snapshot = await getActiveSnapshot();
        const active = snapshot && snapshot.active;
        if (
          !active ||
          active.gameId !== job.gameId ||
          active.startedAt !== job.startedAt ||
          active.tabId !== tabId
        ) {
          return;
        }
        await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
        await chrome.tabs.sendMessage(tabId, {
          type: 'GD_CLAIM_START',
          payload: { gameId: job.gameId, platform: job.platform, trigger: job.trigger },
        });
      } catch {
        // The tab may have closed or navigated; the normal lifecycle handles it.
      }
    }, delay);
    frameRefreshTimers.push(timer);
  }
}

function cloneGames(games) {
  return Array.isArray(games) ? games.map((g) => (g && typeof g === 'object' ? { ...g } : g)) : [];
}

function findGame(games, gameId) {
  return games.find((g) => g && g.id === gameId) || null;
}

function clearClaimFields(game) {
  game.actionReason = null;
  game.claimError = '';
  game.claimTabId = null;
  game.claimTrigger = null;
  game.claimReengageCount = 0;
  game.lastProgress = null;
}

function resetToAvailable(game, now) {
  game.status = 'available';
  clearClaimFields(game);
  game.updatedAt = now;
}

function platformName(id) {
  return PLATFORMS[id]?.name || id || 'store';
}

function reasonMessage(reason, fallback) {
  return fallback || claimReasonMeta(reason)?.detail || CLAIM_REASONS.unknown_error.detail;
}

// ---------------------------------------------------------------------------
// Permissions, tabs, notifications
// ---------------------------------------------------------------------------

async function missingOptionalOrigins(platform) {
  const origins = getOptionalOrigins(platform);
  const missing = [];
  for (const origin of origins) {
    try {
      const granted = await chrome.permissions.contains({ origins: [origin] });
      if (!granted) missing.push(origin);
    } catch {
      missing.push(origin);
    }
  }
  return missing;
}

async function closeTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // Tab already closed.
  }
}

async function focusTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    if (tab && Number.isInteger(tab.windowId)) {
      try {
        await chrome.windows.update(tab.windowId, { focused: true });
      } catch {
        // Window may have been closed; tab focus was still attempted.
      }
    }
  } catch {
    // Tab no longer exists — the dashboard still shows the fallback card.
  }
}

function showNotification(title, message) {
  try {
    const maybe = chrome.notifications.create(`giftdrop-${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon128.png'),
      title,
      message,
      priority: 1,
    });
    if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
  } catch {
    // Notifications may be unavailable in some environments; never fail a claim.
  }
}

function classifyNonAllowedUrl(url) {
  const value = String(url || '');
  if (/login|signin|sign-in|accounts\.epicgames\.com|login\.live\.com|login\.microsoftonline\.com|id\.epicgames\.com/i.test(value)) {
    return 'login_required';
  }
  if (/two-?factor|\/mfa|\/2fa|otc|verify-?identity|proof/i.test(value)) return 'two_factor_required';
  if (/captcha|challenge|turnstile|hcaptcha|recaptcha/i.test(value)) return 'captcha_required';
  if (/agegate|age-gate|agecheck|\/age(?:check)?(?:\/|\?|$)/i.test(value)) return 'age_gate';
  return 'external_page';
}

function nonAllowedMessage(reason, url) {
  if (reason === 'external_page') {
    let host = 'an external page';
    try {
      host = new URL(url).hostname;
    } catch {
      // Keep generic.
    }
    return `The claim link opened ${host}, outside the storefront. Finish it manually in that tab if it is safe, or resume from the store card.`;
  }
  return reasonMessage(reason);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForTabReady(tabId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastTab = null;
  while (Date.now() < deadline) {
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      const error = new Error('Tab was closed');
      error.code = 'tab_closed';
      throw error;
    }
    lastTab = tab;
    const url = tab.url || tab.pendingUrl || '';
    if (tab.status === 'complete' && url && url !== 'about:blank') return tab;
    await sleep(350);
  }
  const error = new Error('Tab load timed out');
  error.code = 'tab_timeout';
  error.tab = lastTab;
  throw error;
}

// ---------------------------------------------------------------------------
// Queue timing / alarms
// ---------------------------------------------------------------------------

async function syncClaimAlarm(queue, settings) {
  try {
    let wakeAt = 0;
    if (queue.active && !queue.active.demo) {
      wakeAt = Number(queue.active.timeoutAt) || Date.now() + CLAIM_TIMING.flowWatchdogMs;
    } else if (!queue.active && settings.autoClaim && queue.pending.length) {
      wakeAt = Number(queue.nextRunAt) || Date.now() + 1500;
    }
    if (!wakeAt) {
      await chrome.alarms.clear(ALARM_NAMES.claimNudge);
    } else {
      await chrome.alarms.create(ALARM_NAMES.claimNudge, {
        when: Math.max(Date.now() + 1200, wakeAt),
      });
    }
  } catch {
    // Alarm scheduling is a safety net; timers still work while the worker lives.
  }
}

/**
 * Arm the in-memory queue timer and the persisted alarm from current storage.
 * Safe to call after every state mutation; reads a fresh snapshot.
 */
export async function armFromState() {
  if (queueTimer) {
    clearTimeout(queueTimer);
    queueTimer = null;
  }
  let state;
  try {
    state = await getFullState();
  } catch {
    return;
  }
  const { claimQueue: queue, settings } = state;
  if (!queue.active && settings.autoClaim && queue.pending.length) {
    const target = Number(queue.nextRunAt) || Date.now();
    const delay = Math.max(0, target - Date.now());
    queueTimer = setTimeout(() => {
      queueTimer = null;
      processQueue().catch(() => {});
    }, delay + 20);
  }
  await syncClaimAlarm(queue, settings);
}

// ---------------------------------------------------------------------------
// Demo claims (no tabs, no network)
// ---------------------------------------------------------------------------

function scheduleDemoFinish(job) {
  setTimeout(() => {
    finishDemoClaim(job).catch(() => {});
  }, CLAIM_TIMING.demoClaimDurationMs);
  broadcast('claim_started', {
    gameId: job.gameId,
    platform: job.platform,
    title: job.title,
    trigger: job.trigger,
    demo: true,
  });
}

async function finishDemoClaim(job) {
  let finished = null;
  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      if (!queue.active || !queue.active.demo || queue.active.gameId !== job.gameId || queue.active.startedAt !== job.startedAt) {
        return {};
      }
      const now = Date.now();
      const games = cloneGames(data.games);
      const game = findGame(games, job.gameId);
      if (!game) {
        queue.active = null;
        return { claimQueue: queue };
      }
      const active = queue.active;
      game.status = 'claimed';
      game.claimedAt = now;
      game.claimMethod = active.trigger;
      game.updatedAt = now;
      clearClaimFields(game);
      const history = Array.isArray(data.history) ? data.history.map((h) => ({ ...h })) : [];
      if (!history.some((h) => h && h.gameId === game.id)) {
        history.push({
          id: `history:${game.id}:${now}`,
          gameId: game.id,
          platform: game.platform,
          title: game.title,
          originalPrice: game.originalPrice,
          currency: game.currency,
          claimedAt: now,
          method: active.trigger,
          demo: true,
        });
      }
      queue.active = null;
      queue.lastRunAt = now;
      queue.pending = settings.autoClaim ? queue.pending : [];
      queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, true) : 0;
      finished = {
        gameId: game.id,
        platform: game.platform,
        title: game.title,
        trigger: active.trigger,
        demo: true,
      };
      return { games, history, claimQueue: queue };
    });
  });
  if (finished) {
    broadcast('claim_success', finished);
    await armFromState();
  }
}

// ---------------------------------------------------------------------------
// State transition helpers (called while holding the lock)
// ---------------------------------------------------------------------------

/**
 * Mark the currently active job as action_required, clear active, and schedule
 * the next queued item. Returns focus/broadcast info, or null if the job is no
 * longer active.
 */
async function fallbackActive(job, reason, message, { focus = true } = {}) {
  let info = null;
  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.gameId !== job.gameId || active.startedAt !== job.startedAt) return {};
      const now = Date.now();
      const games = cloneGames(data.games);
      const game = findGame(games, active.gameId);
      const normalizedReason = CLAIM_REASONS[reason] ? reason : 'unknown_error';
      const normalizedMessage = typeof message === 'string' && message.trim()
        ? message.trim().slice(0, 400)
        : reasonMessage(normalizedReason);
      if (game) {
        game.status = 'action_required';
        game.actionReason = normalizedReason;
        game.claimError = normalizedMessage;
        game.claimTabId = Number.isInteger(active.tabId) ? active.tabId : null;
        game.claimTrigger = active.trigger;
        game.lastProgress = null;
        game.updatedAt = now;
      }
      queue.active = null;
      queue.lastRunAt = now;
      queue.pending = settings.autoClaim ? queue.pending : [];
      queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
      info = {
        gameId: active.gameId,
        platform: active.platform,
        title: game?.title || 'Game',
        reason: normalizedReason,
        message: normalizedMessage,
        tabId: Number.isInteger(active.tabId) ? active.tabId : null,
        trigger: active.trigger,
      };
      return { ...(game ? { games } : {}), claimQueue: queue };
    });
  });
  if (!info) return null;
  if (focus && info.tabId != null) await focusTab(info.tabId);
  broadcast('claim_action_required', info);
  await armFromState();
  return info;
}

/**
 * A manual claim could not start in the tab (e.g. optional site access was
 * denied). Keep the game available and tell the dashboard why.
 */
async function resetManualAvailable(job, reason, message, { close = false, focus = false, origins = [] } = {}) {
  let info = null;
  let tabIdToClose = null;
  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.gameId !== job.gameId || active.startedAt !== job.startedAt) return {};
      const now = Date.now();
      const games = cloneGames(data.games);
      const game = findGame(games, active.gameId);
      if (game && game.status === 'claiming') resetToAvailable(game, now);
      tabIdToClose = Number.isInteger(active.tabId) ? active.tabId : null;
      queue.active = null;
      queue.lastRunAt = 0;
      queue.pending = [];
      queue.nextRunAt = 0;
      info = {
        gameId: active.gameId,
        platform: active.platform,
        title: game?.title || 'Game',
        reason,
        message: message || reasonMessage(reason),
        origins,
        tabId: tabIdToClose,
      };
      return games ? { games, claimQueue: queue } : { claimQueue: queue };
    });
  });
  if (!info) return null;
  if (close && tabIdToClose != null) await closeTab(tabIdToClose);
  else if (focus && tabIdToClose != null) await focusTab(tabIdToClose);
  broadcast('claim_failed', info);
  await armFromState();
  return info;
}

// ---------------------------------------------------------------------------
// Live tab claim flow
// ---------------------------------------------------------------------------

function makeJob(active, game) {
  return {
    gameId: active.gameId,
    platform: active.platform,
    title: game?.title || 'Game',
    claimUrl: game?.claimUrl || game?.storeUrl || '',
    trigger: active.trigger || 'manual',
    demo: Boolean(active.demo),
    startedAt: active.startedAt,
    tabId: Number.isInteger(active.tabId) ? active.tabId : null,
  };
}

async function getActiveSnapshot() {
  const state = await getFullState();
  if (!state.claimQueue.active) return null;
  const game = state.games.find((g) => g && g.id === state.claimQueue.active.gameId);
  return { state, active: state.claimQueue.active, game };
}

async function isJobStillActive(job) {
  const snapshot = await getActiveSnapshot();
  return Boolean(
    snapshot &&
      snapshot.active.gameId === job.gameId &&
      snapshot.active.startedAt === job.startedAt &&
      !snapshot.active.demo,
  );
}

/**
 * Inject the shared engine + platform flow into a loaded tab and start it.
 * Assumes `job` belongs to the active claim placeholder that was persisted.
 */
async function runInjection(job, tab) {
  if (!tab || !Number.isInteger(tab.id)) return;
  const snapshot = await getActiveSnapshot();
  if (
    !snapshot ||
    snapshot.active.gameId !== job.gameId ||
    snapshot.active.startedAt !== job.startedAt ||
    snapshot.active.demo
  ) {
    return;
  }

  const current = snapshot.active;
  const url = tab.url || tab.pendingUrl || '';
  if (!isAllowedClaimUrl(job.platform, url)) {
    const reason = classifyNonAllowedUrl(url);
    await fallbackActive(job, reason, nonAllowedMessage(reason, url), { focus: true });
    return;
  }

  const missing = await missingOptionalOrigins(job.platform);
  if (missing.length) {
    if (current.trigger === 'auto') {
      await fallbackActive(job, 'permission_required', reasonMessage('permission_required'), { focus: true });
    } else {
      await resetManualAvailable(job, 'permission_required', reasonMessage('permission_required'), {
        close: false,
        focus: true,
        origins: missing,
      });
    }
    return;
  }

  const files = ENGINE_FILES[job.platform];
  if (!files) {
    await fallbackActive(job, 'dom_mismatch', `GiftDrop has no claim flow for ${platformName(job.platform)} yet.`, { focus: true });
    return;
  }

  // Scripts are injected dynamically (not declared as manifest content
  // scripts), so "all_frames" is expressed on the injection target. Epic's
  // checkout can live in an embedded iframe and Microsoft Store's buy box is
  // often an iframe, so those platforms inject into every permitted frame;
  // the shared engine makes sub-frames silent on "controls not found" while
  // still reporting real blockers, paid totals and success.
  const injectAllFrames = ALL_FRAMES_PLATFORMS.has(job.platform);
  try {
    if (injectAllFrames) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files });
      } catch (frameError) {
        // A cross-origin child frame outside our host permissions can make
        // Chrome refuse the all-frames call. Never lose the top-frame flow.
        if (/No tab with id|tab was closed|Invalid tab/i.test(String(frameError?.message || ''))) throw frameError;
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files });
      }
    } else {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files });
    }
  } catch (error) {
    // Re-check permission: executeScript reports a generic error when host
    // access is missing or the page navigated mid-injection.
    const missingNow = await missingOptionalOrigins(job.platform);
    const stillActive = await isJobStillActive(job);
    if (!stillActive) return;
    if (missingNow.length) {
      if (current.trigger === 'auto') {
        await fallbackActive(job, 'permission_required', reasonMessage('permission_required'), { focus: true });
      } else {
        await resetManualAvailable(job, 'permission_required', reasonMessage('permission_required'), {
          focus: true,
          origins: missingNow,
        });
      }
      return;
    }
    if (/No tab with id|tab was closed|Invalid tab/i.test(String(error?.message || ''))) {
      await handleTabRemoved(tab.id);
      return;
    }
    await fallbackActive(
      job,
      'dom_mismatch',
      "GiftDrop couldn't run on this storefront page. Chrome blocked script injection, or the page changed while loading.",
      { focus: true },
    );
    return;
  }

  // Record injection before messaging the content script so a fast reply can
  // never race the queue state.
  let attached = false;
  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.gameId !== job.gameId || active.startedAt !== job.startedAt) return {};
      const now = Date.now();
      active.tabId = tab.id;
      active.injectedAt = now;
      active.timeoutAt = now + CLAIM_TIMING.flowWatchdogMs;
      queue.active = active;
      attached = true;
      return { claimQueue: queue };
    });
  });
  if (!attached) return;

  await armFromState();
  try {
    const sending = chrome.tabs.sendMessage(tab.id, {
      type: 'GD_CLAIM_START',
      payload: {
        gameId: job.gameId,
        platform: job.platform,
        trigger: job.trigger,
      },
    });
    if (sending && typeof sending.catch === 'function') sending.catch(() => {});
  } catch {
    // The content script may have been unloaded by a navigation; tabs.onUpdated
    // or the watchdog alarm will reconcile it.
  }
  // Catch checkout / buy-box iframes that mount after the initial injection.
  if (injectAllFrames) scheduleFrameRefreshes(job, tab.id);
}

async function launchLiveClaim(job) {
  let tab = null;
  try {
    if (job.existingTabId) {
      tab = await chrome.tabs.update(job.existingTabId, { url: job.claimUrl, active: true });
      if (!tab) tab = await chrome.tabs.get(job.existingTabId);
      if (tab) tab = { ...tab, url: job.claimUrl };
    } else {
      tab = await chrome.tabs.create({ url: job.claimUrl, active: job.trigger === 'manual' });
    }
  } catch (error) {
    await fallbackActive(
      job,
      'unknown_error',
      "GiftDrop couldn't open the storefront tab. Check the claim link and try again.",
      { focus: false },
    );
    return;
  }
  if (!tab || !Number.isInteger(tab.id)) {
    await fallbackActive(job, 'unknown_error', "GiftDrop couldn't open the storefront tab.", { focus: false });
    return;
  }

  const tabId = tab.id;
  let attached = false;
  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.gameId !== job.gameId || active.startedAt !== job.startedAt) return {};
      if (active.tabId != null && active.tabId !== tabId) return {};
      active.tabId = tabId;
      active.timeoutAt = Date.now() + CLAIM_TIMING.tabLoadTimeoutMs + CLAIM_TIMING.flowWatchdogMs + 4000;
      queue.active = active;
      attached = true;
      return { claimQueue: queue };
    });
  });
  if (!attached) {
    await closeTab(tabId);
    return;
  }
  await armFromState();
  broadcast('claim_tab_opened', {
    gameId: job.gameId,
    platform: job.platform,
    tabId,
    trigger: job.trigger,
  });

  let readyTab;
  try {
    readyTab = await waitForTabReady(tabId, CLAIM_TIMING.tabLoadTimeoutMs);
  } catch (error) {
    if (error.code === 'tab_closed') {
      await handleTabRemoved(tabId);
      return;
    }
    if (!(await isJobStillActive(job))) return;
    const tabs = await chrome.tabs.get(tabId).catch(() => null);
    const url = tabs?.url || '';
    if (url) {
      // The page may already be usable but never reached status=complete
      // (slow ads). Try the normal classification/injection path.
      await runInjection(job, { ...tabs, status: 'complete', url });
    } else {
      await fallbackActive(
        job,
        'unknown_error',
        'The storefront page took too long to load. Check the tab, then choose Recheck & resume.',
        { focus: true },
      );
    }
    return;
  }

  await runInjection(job, readyTab);
}

/**
 * Used by recovery / auto-reengage when the active placeholder already has a
 * tab. Waits for that tab to finish loading (if needed) and injects.
 */
async function attachExistingActive(job, tabId) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    await handleTabRemoved(tabId);
    return;
  }
  if (tab.status !== 'complete' || !(tab.url || tab.pendingUrl)) {
    try {
      tab = await waitForTabReady(tabId, CLAIM_TIMING.tabLoadTimeoutMs);
    } catch (error) {
      if (error.code === 'tab_closed') {
        await handleTabRemoved(tabId);
        return;
      }
      if (!(await isJobStillActive(job))) return;
      const current = await chrome.tabs.get(tabId).catch(() => null);
      if (!current || !current.url) {
        await fallbackActive(
          job,
          'unknown_error',
          'The storefront page took too long to load. Check the tab, then choose Recheck & resume.',
          { focus: true },
        );
        return;
      }
      tab = { ...current, status: 'complete' };
    }
  }
  if (!(await isJobStillActive(job))) return;
  if (!isAllowedClaimUrl(job.platform, tab.url || '')) {
    const reason = classifyNonAllowedUrl(tab.url || '');
    await fallbackActive(job, reason, nonAllowedMessage(reason, tab.url || ''), { focus: true });
    return;
  }
  await runInjection(job, tab);
}

async function attachExistingOrFresh(job, tabId, { freshNavigation = false } = {}) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    await handleTabRemoved(tabId);
    return;
  }
  if (freshNavigation) {
    try {
      tab = await chrome.tabs.update(tabId, { url: job.claimUrl, active: true });
      if (!tab) tab = { ...(await chrome.tabs.get(tabId)), url: job.claimUrl };
      else tab = { ...tab, url: job.claimUrl };
    } catch {
      await handleTabRemoved(tabId);
      return;
    }
  }
  await attachExistingActive(job, tabId);
}

// ---------------------------------------------------------------------------
// Public: manual claim / resume
// ---------------------------------------------------------------------------

async function preflightManual(gameId) {
  const state = await getFullState();
  const game = state.games.find((g) => g && g.id === gameId);
  if (!game) return { error: { ok: false, error: 'not_found', message: 'Game not found in your library.' } };
  if (game.demo !== state.settings.demoMode) {
    return { error: { ok: false, error: 'mode_mismatch', message: 'That card belongs to another library mode. Refresh and try again.' } };
  }
  if (!state.platforms[game.platform]?.enabled) {
    return { error: { ok: false, error: 'platform_disabled', message: `${platformName(game.platform)} is switched off.` } };
  }
  if (game.status === 'claimed') {
    return { error: { ok: false, error: 'already_claimed', message: 'This game is already marked as claimed.' } };
  }
  if (game.status === 'skipped') {
    return { error: { ok: false, error: 'skipped', message: 'This game was skipped. Restore it before claiming.' } };
  }
  if (!game.demo) {
    // External claim links (for example a GamerPower giveaway page) cannot run
    // our engine at all, so don't demand storefront site access up front — the
    // tab flow will classify them as external_page and leave the tab open.
    const onStorefront = isAllowedClaimUrl(game.platform, game.claimUrl || game.storeUrl || '');
    if (onStorefront) {
      const missing = await missingOptionalOrigins(game.platform);
      if (missing.length) {
        return {
          error: {
            ok: false,
            error: 'permission_required',
            message: `Allow GiftDrop site access to ${platformName(game.platform)} to run this claim.`,
            origins: missing,
          },
        };
      }
    }
  }
  return { state, game };
}

async function manualClaimInternal(gameId, { resume = false } = {}) {
  if (typeof gameId !== 'string' || !gameId) {
    return { ok: false, error: 'invalid_request', message: 'Missing game id.' };
  }
  const pre = await preflightManual(gameId);
  if (pre.error) {
    // If the preflight failed because site access is missing on an already
    // blocked item, keep its action_required state and return guidance.
    return pre.error;
  }
  if (resume && pre.game.status !== 'action_required') {
    if (pre.game.status === 'available') {
      return manualClaimInternal(gameId, { resume: false });
    }
    return { ok: false, error: 'not_action_required', message: 'This game is not waiting for action.' };
  }
  if (!resume && pre.game.status === 'action_required') {
    return manualClaimInternal(gameId, { resume: true });
  }

  let info = null;
  let tabsToClose = [];

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const platforms = sanitizePlatforms(data.platforms);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);
      const now = Date.now();

      if (!game) {
        info = { ok: false, error: 'not_found', message: 'Game not found in your library.' };
        return {};
      }
      if (game.demo !== settings.demoMode) {
        info = { ok: false, error: 'mode_mismatch', message: 'That card belongs to another library mode.' };
        return {};
      }
      if (!platforms[game.platform]?.enabled) {
        info = { ok: false, error: 'platform_disabled', message: `${platformName(game.platform)} is switched off.` };
        return {};
      }
      if (game.status === 'claimed') {
        info = { ok: false, error: 'already_claimed', message: 'This game is already marked as claimed.' };
        return {};
      }
      if (game.status === 'skipped') {
        info = { ok: false, error: 'skipped', message: 'This game was skipped. Restore it before claiming.' };
        return {};
      }
      if (resume && game.status !== 'action_required') {
        info = { ok: false, error: 'not_action_required', message: 'This game is no longer waiting for action.' };
        return {};
      }
      if (!resume && game.status === 'action_required') {
        // Dashboard should call RESUME_CLAIM; still handle gracefully.
        info = { ok: false, error: 'action_required', message: 'Use Recheck & resume to continue this claim.' };
        return {};
      }
      if (queue.active && queue.active.trigger === 'manual') {
        if (queue.active.gameId === gameId) {
          info = { ok: true, alreadyRunning: true, gameId, platform: game.platform, demo: Boolean(queue.active.demo) };
        } else {
          info = { ok: false, error: 'claim_in_progress', message: 'Another claim is already in progress. Wait for it to finish.' };
        }
        return {};
      }
      if (game.status === 'claiming') {
        // An automatic claim of this same game may be pre-empted below. Any
        // other claiming state (manual claim or orphan) blocks a new manual one.
        const preemptableAuto = queue.active && queue.active.trigger === 'auto' && queue.active.gameId === gameId;
        if (!preemptableAuto) {
          info = { ok: false, error: 'claim_in_progress', message: 'This game is already being claimed.' };
          return {};
        }
      }

      // Manual claim pre-empts any active automatic claim and clears pending
      // automatic work so the two flows can never fight over the same tabs.
      if (queue.active && queue.active.trigger === 'auto') {
        const autoTabId = queue.active.tabId;
        const autoGame = findGame(games, queue.active.gameId);
        if (Number.isInteger(autoTabId)) tabsToClose.push(autoTabId);
        if (autoGame && autoGame.status === 'claiming') resetToAvailable(autoGame, now);
        queue.active = null;
      }
      queue.pending = [];
      queue.nextRunAt = 0;

      const existingTabId = resume && Number.isInteger(game.claimTabId) ? game.claimTabId : null;
      const active = {
        gameId: game.id,
        platform: game.platform,
        tabId: existingTabId,
        trigger: 'manual',
        startedAt: now,
        timeoutAt: now + CLAIM_TIMING.tabLoadTimeoutMs + CLAIM_TIMING.flowWatchdogMs + 4000,
        demo: Boolean(game.demo),
        injectedAt: 0,
        reengageCount: 0,
      };
      queue.active = active;
      game.status = 'claiming';
      clearClaimFields(game);
      game.claimTabId = existingTabId;
      game.claimTrigger = 'manual';
      game.updatedAt = now;

      info = {
        ok: true,
        gameId: game.id,
        platform: game.platform,
        title: game.title,
        demo: Boolean(game.demo),
        claimUrl: game.claimUrl || game.storeUrl,
        resumed: resume,
        trigger: 'manual',
        startedAt: now,
        existingTabId,
        tabId: existingTabId,
      };
      return { games, claimQueue: queue };
    });
  });

  for (const tabId of tabsToClose) await closeTab(tabId);
  if (!info) return { ok: false, error: 'unknown_error', message: 'Could not start the claim.' };
  if (!info.ok) return info;

  broadcast('claim_started', {
    gameId: info.gameId,
    platform: info.platform,
    title: info.title,
    trigger: 'manual',
    demo: info.demo,
    resumed: Boolean(info.resumed),
  });

  if (info.alreadyRunning) {
    await armFromState();
    return { ok: true, alreadyRunning: true, gameId: info.gameId, demo: info.demo };
  }

  if (info.demo) {
    scheduleDemoFinish({
      gameId: info.gameId,
      platform: info.platform,
      title: info.title,
      trigger: 'manual',
      demo: true,
      startedAt: info.startedAt,
    });
    return { ok: true, gameId: info.gameId, demo: true, trigger: 'manual' };
  }

  const job = {
    gameId: info.gameId,
    platform: info.platform,
    title: info.title,
    claimUrl: info.claimUrl,
    trigger: 'manual',
    demo: false,
    startedAt: info.startedAt,
    tabId: info.existingTabId,
    existingTabId: info.existingTabId,
  };
  // Fire and forget: the dashboard gets its answer as soon as the claim is
  // reserved; loading and progress arrive through storage/runtime broadcasts.
  void (async () => {
    await armFromState();
    if (job.existingTabId) await attachExistingOrFresh(job, job.existingTabId, { freshNavigation: true });
    else await launchLiveClaim(job);
  })().catch(() => {});

  return { ok: true, gameId: info.gameId, demo: false, trigger: 'manual', tabId: info.existingTabId || null };
}

export async function handleClaimGame(gameId) {
  return manualClaimInternal(gameId, { resume: false });
}

export async function handleResumeClaim(gameId) {
  return manualClaimInternal(gameId, { resume: true });
}

// ---------------------------------------------------------------------------
// Automatic queue
// ---------------------------------------------------------------------------

/**
 * Queue every available card (or only the supplied IDs) for automatic claim.
 * No-op unless settings.autoClaim is ON. Order is soonest-expiring first.
 */
export async function enqueueAutoClaims(gameIds = null) {
  let result = { added: 0, pending: 0 };
  const onlyIds = Array.isArray(gameIds) ? new Set(gameIds) : null;
  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const platforms = sanitizePlatforms(data.platforms);
      const queue = sanitizeClaimQueue(data.claimQueue);
      if (!settings.autoClaim) {
        result = { added: 0, pending: queue.pending.length };
        return {};
      }
      const games = Array.isArray(data.games) ? data.games : [];
      const now = Date.now();
      const queuedIds = new Set(queue.pending.map((p) => p.gameId));
      const activeId = queue.active ? queue.active.gameId : null;
      const additions = [];
      for (const game of games) {
        if (!game || !game.id || game.demo !== settings.demoMode) continue;
        if (onlyIds && !onlyIds.has(game.id)) continue;
        if (game.status !== 'available') continue;
        if (!(Number(game.expiresAt) > now)) continue;
        if (!platforms[game.platform]?.enabled) continue;
        if (queuedIds.has(game.id) || game.id === activeId) continue;
        queuedIds.add(game.id);
        additions.push({ gameId: game.id, platform: game.platform, queuedAt: now });
      }
      if (!additions.length) {
        result = { added: 0, pending: queue.pending.length };
        return {};
      }
      const expiryMap = new Map(games.map((g) => [g.id, Number(g.expiresAt) || 0]));
      queue.pending = [...queue.pending, ...additions].sort(
        (a, b) => (expiryMap.get(a.gameId) || 0) - (expiryMap.get(b.gameId) || 0) || String(a.gameId).localeCompare(String(b.gameId)),
      );
      if (!queue.active && (!queue.nextRunAt || queue.nextRunAt <= now)) {
        queue.nextRunAt = now + randomDelay(settings, settings.demoMode);
      }
      result = { added: additions.length, pending: queue.pending.length };
      return { claimQueue: queue };
    });
  });
  if (result.added > 0) broadcast('auto_queue_updated', result);
  await armFromState();
  return { ok: true, ...result };
}

async function processQueue() {
  let launch = null;
  let changedWithoutLaunch = false;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const platforms = sanitizePlatforms(data.platforms);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const now = Date.now();

      if (queue.active) return {};
      if (!settings.autoClaim) {
        if (queue.pending.length || queue.nextRunAt) {
          queue.pending = [];
          queue.nextRunAt = 0;
          changedWithoutLaunch = true;
          return { claimQueue: queue };
        }
        return {};
      }
      if (!queue.pending.length) {
        if (queue.nextRunAt) {
          queue.nextRunAt = 0;
          changedWithoutLaunch = true;
          return { claimQueue: queue };
        }
        return {};
      }
      if (queue.nextRunAt && now + 60 < queue.nextRunAt) {
        // Woke early; armFromState will set another timer/alarm for the remainder.
        return {};
      }

      let picked = null;
      const remaining = [...queue.pending];
      while (remaining.length) {
        const item = remaining.shift();
        const game = findGame(games, item.gameId);
        if (!game || !game.id) continue;
        if (Boolean(game.demo) !== Boolean(settings.demoMode)) continue;
        if (!platforms[game.platform]?.enabled) continue;
        if (game.status !== 'available') continue;
        if (!(Number(game.expiresAt) > now)) continue;
        picked = { item, game };
        break;
      }

      if (!picked) {
        queue.pending = [];
        queue.nextRunAt = 0;
        changedWithoutLaunch = true;
        return { claimQueue: queue };
      }

      const { game } = picked;
      const active = {
        gameId: game.id,
        platform: game.platform,
        tabId: null,
        trigger: 'auto',
        startedAt: now,
        timeoutAt: now + CLAIM_TIMING.tabLoadTimeoutMs + CLAIM_TIMING.flowWatchdogMs + 4000,
        demo: Boolean(game.demo),
        injectedAt: 0,
        reengageCount: 0,
      };
      queue.active = active;
      queue.pending = remaining;
      queue.nextRunAt = 0;
      game.status = 'claiming';
      clearClaimFields(game);
      game.claimTrigger = 'auto';
      game.updatedAt = now;

      launch = {
        demo: Boolean(game.demo),
        job: {
          gameId: game.id,
          platform: game.platform,
          title: game.title,
          claimUrl: game.claimUrl || game.storeUrl,
          trigger: 'auto',
          demo: Boolean(game.demo),
          startedAt: now,
          tabId: null,
          existingTabId: null,
        },
      };
      return { games, claimQueue: queue };
    });
  });

  if (!launch) {
    if (changedWithoutLaunch) await armFromState();
    return;
  }

  await armFromState();
  if (launch.demo) {
    scheduleDemoFinish(launch.job);
    return;
  }
  broadcast('claim_started', {
    gameId: launch.job.gameId,
    platform: launch.job.platform,
    title: launch.job.title,
    trigger: 'auto',
    demo: false,
  });
  void launchLiveClaim(launch.job).catch(() => {});
}

/**
 * Cancel automatic work: pending auto items, and optionally an active automatic
 * claim. A manual claim in progress is never disturbed.
 *
 * @param {{all?: boolean, preemptForManual?: boolean, platform?: string, reason?: string}} options
 */
export async function cancelAutoWork({ all = false, preemptForManual = false, platform = null, reason = 'cancelled' } = {}) {
  const closing = [];
  const cancelledGameIds = [];
  let changed = false;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const now = Date.now();
      const dropAllPending = all || preemptForManual;

      const beforePending = queue.pending.length;
      if (dropAllPending) queue.pending = [];
      else if (platform) queue.pending = queue.pending.filter((p) => p.platform !== platform);
      if (queue.pending.length !== beforePending) changed = true;

      if (
        queue.active &&
        queue.active.trigger === 'auto' &&
        (all || preemptForManual || !platform || queue.active.platform === platform)
      ) {
        const active = queue.active;
        if (Number.isInteger(active.tabId)) closing.push(active.tabId);
        const game = findGame(games, active.gameId);
        if (game && game.status === 'claiming') {
          resetToAvailable(game, now);
          cancelledGameIds.push(game.id);
          changed = true;
        }
        queue.active = null;
        changed = true;
      }

      if (!queue.pending.length) {
        if (queue.nextRunAt !== 0) {
          queue.nextRunAt = 0;
          changed = true;
        }
      } else if (!queue.active && (!queue.nextRunAt || queue.nextRunAt < now)) {
        queue.nextRunAt = now + randomDelay(settings, settings.demoMode);
        changed = true;
      }

      if (!changed) return {};
      return { ...(cancelledGameIds.length ? { games } : {}), claimQueue: queue };
    });
  });

  for (const tabId of closing) await closeTab(tabId);
  if (cancelledGameIds.length) {
    broadcast('auto_claims_cancelled', { gameIds: cancelledGameIds, platform, reason });
  }
  await armFromState();
  return { ok: true, cancelledGameIds };
}

/**
 * Cancel everything, including an active manual claim. Used when switching
 * between demo and live libraries. Tabs left open for action_required cards are
 * not touched (their fallback watcher will simply find no active claim).
 */
export async function cancelAllClaims({ reason = 'cancelled' } = {}) {
  const closing = [];
  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const now = Date.now();
      let changed = false;
      if (queue.active) {
        if (Number.isInteger(queue.active.tabId)) closing.push(queue.active.tabId);
        queue.active = null;
        changed = true;
      }
      if (queue.pending.length) {
        queue.pending = [];
        changed = true;
      }
      if (queue.nextRunAt) {
        queue.nextRunAt = 0;
        changed = true;
      }
      for (const game of games) {
        if (game && game.status === 'claiming') {
          resetToAvailable(game, now);
          changed = true;
        }
      }
      if (!changed) return {};
      return { games, claimQueue: queue };
    });
  });
  for (const tabId of closing) await closeTab(tabId);
  broadcast('claims_cancelled', { reason });
  await armFromState();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Content-script messages
// ---------------------------------------------------------------------------

export async function handleClaimProgress(payload, sender) {
  const tabId = sender?.tab?.id;
  const gameId = payload && typeof payload.gameId === 'string' ? payload.gameId : '';
  if (!Number.isInteger(tabId) || !gameId) return { ok: false };
  let info = null;

  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.tabId !== tabId || active.gameId !== gameId) return {};
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);
      if (!game) return {};
      const now = Date.now();
      game.lastProgress = {
        step: String(payload.step || 'working').slice(0, 40),
        message: String(payload.message || '').trim().slice(0, 200),
        at: now,
      };
      info = { gameId, step: game.lastProgress.step, message: game.lastProgress.message, at: now };
      return { games };
    });
  });

  if (info) broadcast('claim_progress', info);
  return { ok: Boolean(info) };
}

export async function handleClaimResult(payload, sender) {
  const tabId = sender?.tab?.id;
  const gameId = payload && typeof payload.gameId === 'string' ? payload.gameId : '';
  const outcome = payload && payload.outcome;
  if (!Number.isInteger(tabId) || !gameId || (outcome !== 'success' && outcome !== 'action_required')) {
    return { ok: false };
  }

  let successInfo = null;
  let fallbackInfo = null;
  let tabToClose = null;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.tabId !== tabId || active.gameId !== gameId) return {};
      const now = Date.now();
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);

      if (outcome === 'success') {
        if (game) {
          game.status = 'claimed';
          game.claimedAt = now;
          game.claimMethod = active.trigger;
          game.updatedAt = now;
          clearClaimFields(game);
        }
        const history = Array.isArray(data.history) ? data.history.map((h) => ({ ...h })) : [];
        if (game && !history.some((h) => h && h.gameId === game.id)) {
          history.push({
            id: `history:${game.id}:${now}`,
            gameId: game.id,
            platform: game.platform,
            title: game.title,
            originalPrice: game.originalPrice,
            currency: game.currency || 'USD',
            claimedAt: now,
            method: active.trigger,
            demo: Boolean(game.demo),
          });
        }
        queue.active = null;
        queue.lastRunAt = now;
        queue.pending = settings.autoClaim ? queue.pending : [];
        queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
        tabToClose = tabId;
        successInfo = {
          gameId,
          platform: active.platform,
          title: game?.title || 'Game',
          originalPriceFormatted: game?.originalPriceFormatted || formatMoney(game?.originalPrice || 0, game?.currency || 'USD'),
          trigger: active.trigger,
          demo: Boolean(game?.demo),
          notifications: settings.notifications,
        };
        return { ...(game ? { games } : {}), history, claimQueue: queue };
      }

      // action_required fallback
      const reason = CLAIM_REASONS[payload.reason] ? payload.reason : 'unknown_error';
      const message = typeof payload.message === 'string' && payload.message.trim()
        ? payload.message.trim().slice(0, 400)
        : reasonMessage(reason);
      if (game) {
        game.status = 'action_required';
        game.actionReason = reason;
        game.claimError = message;
        game.claimTabId = tabId;
        game.claimTrigger = active.trigger;
        game.lastProgress = null;
        game.updatedAt = now;
      }
      queue.active = null;
      queue.lastRunAt = now;
      queue.pending = settings.autoClaim ? queue.pending : [];
      queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
      fallbackInfo = {
        gameId,
        platform: active.platform,
        title: game?.title || 'Game',
        reason,
        message,
        tabId,
        trigger: active.trigger,
      };
      return { ...(game ? { games } : {}), claimQueue: queue };
    });
  });

  if (successInfo) {
    if (tabToClose != null) await closeTab(tabToClose);
    broadcast('claim_success', successInfo);
    if (successInfo.notifications && !successInfo.demo) {
      showNotification(
        `GiftDrop — ${successInfo.title} claimed!`,
        `${successInfo.title} (worth ${successInfo.originalPriceFormatted || 'a paid game'}) is now in your ${platformName(successInfo.platform)} library.`,
      );
    }
    await armFromState();
    return { ok: true };
  }
  if (fallbackInfo) {
    await focusTab(tabId);
    broadcast('claim_action_required', fallbackInfo);
    await armFromState();
    return { ok: true };
  }
  return { ok: false };
}

async function tryAutoReengage({ gameId, tabId, source = 'fallback_cleared' }) {
  if (!Number.isInteger(tabId) || typeof gameId !== 'string' || !gameId) return { ok: false };
  const pre = await getFullState();
  const preGame = pre.games.find((g) => g && g.id === gameId);
  if (!preGame || preGame.demo || preGame.status !== 'action_required' || preGame.claimTabId !== tabId) {
    return { ok: false, code: 'not_waiting' };
  }
  if (pre.claimQueue.active) return { ok: false, code: 'busy' };
  const trigger = preGame.claimTrigger === 'auto' ? 'auto' : 'manual';
  if (trigger === 'auto') {
    if (!pre.settings.autoClaim || pre.settings.demoMode) return { ok: false, code: 'auto_off' };
    if (!pre.platforms[preGame.platform]?.enabled) return { ok: false, code: 'platform_off' };
    const missing = await missingOptionalOrigins(preGame.platform);
    if (missing.length) return { ok: false, code: 'permission_missing' };
  }
  if ((Number(preGame.claimReengageCount) || 0) >= MAX_REENGAGE) return { ok: false, code: 'limit' };

  let job = null;
  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const platforms = sanitizePlatforms(data.platforms);
      const queue = sanitizeClaimQueue(data.claimQueue);
      if (queue.active) return {};
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);
      if (!game || game.demo || game.status !== 'action_required' || game.claimTabId !== tabId) return {};
      if (Boolean(settings.demoMode)) return {};
      if (!platforms[game.platform]?.enabled) return {};
      const effectiveTrigger = game.claimTrigger === 'auto' ? 'auto' : 'manual';
      if (effectiveTrigger === 'auto' && !settings.autoClaim) return {};
      if ((Number(game.claimReengageCount) || 0) >= MAX_REENGAGE) return {};
      const now = Date.now();
      const active = {
        gameId: game.id,
        platform: game.platform,
        tabId,
        trigger: effectiveTrigger,
        startedAt: now,
        timeoutAt: now + CLAIM_TIMING.flowWatchdogMs + 6000,
        demo: false,
        injectedAt: 0,
        reengageCount: 0,
      };
      game.status = 'claiming';
      game.actionReason = null;
      game.claimError = '';
      game.claimTabId = tabId;
      game.claimTrigger = effectiveTrigger;
      game.claimReengageCount = (Number(game.claimReengageCount) || 0) + 1;
      game.updatedAt = now;
      queue.active = active;
      queue.nextRunAt = 0;
      job = {
        gameId: game.id,
        platform: game.platform,
        title: game.title,
        claimUrl: game.claimUrl || game.storeUrl,
        trigger: effectiveTrigger,
        demo: false,
        startedAt: now,
        tabId,
        existingTabId: null,
      };
      return { games, claimQueue: queue };
    });
  });

  if (!job) return { ok: false, code: 'not_waiting' };
  broadcast('claim_resumed', {
    gameId: job.gameId,
    platform: job.platform,
    tabId,
    trigger: job.trigger,
    source,
    auto: job.trigger === 'auto',
  });
  await armFromState();
  void attachExistingActive(job, tabId).catch(() => {});
  return { ok: true, gameId: job.gameId, trigger: job.trigger };
}

export async function handleFallbackCleared(payload, sender) {
  const tabId = sender?.tab?.id;
  const gameId = payload && typeof payload.gameId === 'string' ? payload.gameId : '';
  if (!Number.isInteger(tabId) || !gameId) return { ok: false };
  return tryAutoReengage({ gameId, tabId, source: 'fallback_cleared' });
}

// ---------------------------------------------------------------------------
// Tab lifecycle
// ---------------------------------------------------------------------------

export async function handleTabRemoved(tabId) {
  if (!Number.isInteger(tabId)) return;
  let closedInfo = null;
  let changed = false;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const now = Date.now();
      let localChanged = false;

      if (queue.active && queue.active.tabId === tabId) {
        const active = queue.active;
        const game = findGame(games, active.gameId);
        if (game && game.status === 'claiming') {
          resetToAvailable(game, now);
          localChanged = true;
        }
        queue.active = null;
        queue.lastRunAt = now;
        queue.pending = settings.autoClaim ? queue.pending : [];
        // The page had to be loaded again; do not make the next item inherit a
        // short timer from before this tab was closed.
        queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
        closedInfo = {
          gameId: active.gameId,
          platform: active.platform,
          title: game?.title || 'Game',
          trigger: active.trigger,
          demo: Boolean(active.demo),
        };
        localChanged = true;
      }

      for (const game of games) {
        if (game && game.claimTabId === tabId) {
          game.claimTabId = null;
          localChanged = true;
        }
      }

      if (!localChanged) return {};
      changed = true;
      return { games, claimQueue: queue };
    });
  });

  if (changed) {
    if (closedInfo && !closedInfo.demo) {
      broadcast('claim_tab_closed', closedInfo);
    }
    await armFromState();
  }
}

export async function handleTabUpdated(tabId, changeInfo, tab) {
  if (!Number.isInteger(tabId)) return;
  if (changeInfo && changeInfo.status !== 'complete') return;
  if (!tab || tab.status !== 'complete') return;
  const url = tab.url || '';
  if (!url || url === 'about:blank') return;
  const now = Date.now();

  // 1) Is this a navigation inside the currently active claim tab?
  let activeNav = null;
  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const active = queue.active;
      if (!active || active.demo || active.tabId !== tabId) return {};
      // injectedAt === 0 means initial loading / we are already re-injecting.
      if (!(Number(active.injectedAt) > 0)) return {};
      const games = cloneGames(data.games);
      const game = findGame(games, active.gameId);
      if (active.reengageCount >= 4) {
        // Too many redirects: stop safely in the tab.
        const normalizedReason = 'unknown_error';
        const msg = 'The storefront redirected too many times before the claim could finish. Check the tab and resume manually.';
        if (game) {
          game.status = 'action_required';
          game.actionReason = normalizedReason;
          game.claimError = msg;
          game.claimTabId = tabId;
          game.claimTrigger = active.trigger;
          game.lastProgress = null;
          game.updatedAt = now;
        }
        queue.active = null;
        queue.lastRunAt = now;
        queue.pending = settingsAutoClaim(data) ? queue.pending : [];
        queue.nextRunAt = queue.pending.length && settingsAutoClaim(data) ? now + randomDelay(sanitizeSettings(data.settings), !!sanitizeSettings(data.settings).demoMode) : 0;
        activeNav = {
          mode: 'fallback',
          info: {
            gameId: active.gameId,
            platform: active.platform,
            title: game?.title || 'Game',
            reason: normalizedReason,
            message: msg,
            tabId,
            trigger: active.trigger,
          },
        };
        return { ...(game ? { games } : {}), claimQueue: queue };
      }
      active.injectedAt = 0;
      active.tabId = tabId;
      active.reengageCount = (Number(active.reengageCount) || 0) + 1;
      active.timeoutAt = now + CLAIM_TIMING.flowWatchdogMs;
      queue.active = active;
      if (game) {
        game.lastProgress = {
          step: 'resuming',
          message: 'The storefront page changed. Checking the new page…',
          at: now,
        };
      }
      activeNav = {
        mode: 'navigate',
        job: makeJob(active, game),
        trigger: active.trigger,
      };
      return { ...(game ? { games } : {}), claimQueue: queue };
    });
  });

  if (activeNav) {
    if (activeNav.mode === 'fallback') {
      broadcast('claim_action_required', activeNav.info);
      await focusTab(tabId);
      await armFromState();
      return;
    }
    const job = activeNav.job;
    await armFromState();
    if (!isAllowedClaimUrl(job.platform, url)) {
      const reason = classifyNonAllowedUrl(url);
      await fallbackActive(job, reason, nonAllowedMessage(reason, url), { focus: true });
      return;
    }
    const missing = await missingOptionalOrigins(job.platform);
    if (missing.length) {
      if (job.trigger === 'auto') {
        await fallbackActive(job, 'permission_required', reasonMessage('permission_required'), { focus: true });
      } else {
        await resetManualAvailable(job, 'permission_required', reasonMessage('permission_required'), {
          focus: true,
          origins: missing,
        });
      }
      return;
    }
    await runInjection(job, tab);
    return;
  }

  // 2) A fallback tab (action_required) navigated — for example the user just
  //    finished signing in and the storefront redirected back to the game page.
  //    If it is now a valid storefront page, a bounded auto-recheck may resume.
  if (!isAllowedClaimUrlByAny(url)) return;
  const snapshot = await getFullState();
  const game = snapshot.games.find((g) => g && g.claimTabId === tabId);
  if (!game || game.demo || game.status !== 'action_required' || snapshot.claimQueue.active) return;
  const allowedReasons = new Set([
    'login_required',
    'two_factor_required',
    'captcha_required',
    'age_gate',
    'external_page',
    'permission_required',
  ]);
  if (!allowedReasons.has(game.actionReason)) return;
  if (!isAllowedClaimUrl(game.platform, url)) return;
  await tryAutoReengage({ gameId: game.id, tabId, source: 'tab_navigation' });
}

function settingsAutoClaim(data) {
  return sanitizeSettings(data.settings).autoClaim;
}

function isAllowedClaimUrlByAny(url) {
  return PLATFORM_IDS.some((id) => isAllowedClaimUrl(id, url));
}

// ---------------------------------------------------------------------------
// Alarm, skip / restore, recovery
// ---------------------------------------------------------------------------

export async function handleClaimAlarm() {
  const state = await getFullState();
  const active = state.claimQueue.active;
  if (active && !active.demo) {
    const game = state.games.find((g) => g && g.id === active.gameId);
    const job = makeJob(active, game);
    if (active.timeoutAt && Date.now() >= active.timeoutAt - 100) {
      await fallbackActive(
        job,
        'unknown_error',
        'The claim timed out before the storefront finished. Check the tab, then choose Recheck & resume.',
        { focus: true },
      );
      return;
    }
    await armFromState();
    return;
  }
  if (!active) {
    await processQueue();
    await armFromState();
  }
}

export async function skipGame(gameId) {
  if (typeof gameId !== 'string' || !gameId) {
    return { ok: false, error: 'invalid_request', message: 'Missing game id.' };
  }
  let error = null;
  let skipped = null;
  let tabToClose = null;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);
      if (!game) {
        error = { ok: false, error: 'not_found', message: 'Game not found in your library.' };
        return {};
      }
      if (game.status === 'claimed') {
        error = { ok: false, error: 'already_claimed', message: 'Claimed games cannot be skipped.' };
        return {};
      }
      if (game.status === 'claiming' || (queue.active && queue.active.gameId === gameId)) {
        error = { ok: false, error: 'claim_in_progress', message: 'Wait for the active claim to finish before skipping.' };
        return {};
      }
      if (!queue.active && queue.pending.some((p) => p.gameId === gameId)) {
        queue.pending = queue.pending.filter((p) => p.gameId !== gameId);
        if (!queue.pending.length) queue.nextRunAt = 0;
      }
      const now = Date.now();
      if (Number.isInteger(game.claimTabId)) tabToClose = game.claimTabId;
      game.status = 'skipped';
      game.skippedAt = now;
      game.updatedAt = now;
      clearClaimFields(game);
      game.claimTabId = null;
      skipped = { gameId: game.id, platform: game.platform, title: game.title, demo: Boolean(game.demo) };
      return { games, claimQueue: queue };
    });
  });

  if (error) return error;
  if (tabToClose != null) await closeTab(tabToClose);
  broadcast('game_skipped', skipped);
  await armFromState();
  return { ok: true, ...skipped };
}

export async function restoreGame(gameId) {
  if (typeof gameId !== 'string' || !gameId) {
    return { ok: false, error: 'invalid_request', message: 'Missing game id.' };
  }
  let error = null;
  let restored = null;
  let tabToClose = null;

  await withLock(async () => {
    await transaction((data) => {
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const game = findGame(games, gameId);
      if (!game) {
        error = { ok: false, error: 'not_found', message: 'Game not found in your library.' };
        return {};
      }
      if (game.status !== 'skipped' && game.status !== 'action_required') {
        error = { ok: false, error: 'invalid_state', message: 'Only skipped or action-required games can be restored.' };
        return {};
      }
      if ((queue.active && queue.active.gameId === gameId) || game.status === 'claiming') {
        error = { ok: false, error: 'claim_in_progress', message: 'Wait for the active claim to finish first.' };
        return {};
      }
      const now = Date.now();
      if (Number.isInteger(game.claimTabId)) tabToClose = game.claimTabId;
      resetToAvailable(game, now);
      game.skippedAt = null;
      restored = { gameId: game.id, platform: game.platform, title: game.title, demo: Boolean(game.demo) };
      return { games, claimQueue: queue };
    });
  });

  if (error) return error;
  if (tabToClose != null) await closeTab(tabToClose);
  broadcast('game_restored', restored);
  await armFromState();
  return { ok: true, ...restored };
}

async function recoverClaims() {
  let attachJob = null;
  let attachTabId = null;

  await withLock(async () => {
    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const games = cloneGames(data.games);
      const now = Date.now();
      let changed = false;

      // Release orphaned `claiming` cards (no active queue placeholder).
      for (const game of games) {
        if (game && game.status === 'claiming' && (!queue.active || queue.active.gameId !== game.id)) {
          resetToAvailable(game, now);
          changed = true;
        }
      }

      if (!queue.active) {
        if (queue.pending.length && settings.autoClaim && (!queue.nextRunAt || queue.nextRunAt <= 0)) {
          queue.nextRunAt = now + randomDelay(settings, settings.demoMode);
          changed = true;
        }
        if (!queue.pending.length && queue.nextRunAt) {
          queue.nextRunAt = 0;
          changed = true;
        }
        return changed ? { games, claimQueue: queue } : {};
      }

      const active = queue.active;
      const game = findGame(games, active.gameId);

      if (active.demo) {
        // A demo timer cannot survive a worker restart. Release the placeholder
        // and let the queue continue normally.
        if (game && game.status === 'claiming') resetToAvailable(game, now);
        queue.active = null;
        queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
        return { games, claimQueue: queue };
      }

      if (!Number.isInteger(active.tabId) || !active.startedAt) {
        if (game && game.status === 'claiming') resetToAvailable(game, now);
        queue.active = null;
        queue.nextRunAt = queue.pending.length && settings.autoClaim ? now + randomDelay(settings, settings.demoMode) : 0;
        return { games, claimQueue: queue };
      }

      // If the persisted watchdog has already expired, the normal alarm path
      // will turn it into action_required; keep it active for now so we can
      // classify the tab state below. We synchronously check the tab outside
      // this transaction.
      attachJob = {
        gameId: active.gameId,
        platform: active.platform,
        title: game?.title || 'Game',
        claimUrl: game?.claimUrl || game?.storeUrl || '',
        trigger: active.trigger || 'auto',
        demo: false,
        startedAt: active.startedAt,
        tabId: active.tabId,
        existingTabId: null,
        alreadyInjected: Number(active.injectedAt) > 0,
        timeoutAt: Number(active.timeoutAt) || 0,
      };
      attachTabId = active.tabId;
      return changed ? { games, claimQueue: queue } : {};
    });
  });

  if (attachJob) {
    const job = attachJob;
    let tab = null;
    try {
      tab = await chrome.tabs.get(attachTabId);
    } catch {
      tab = null;
    }
    if (!tab) {
      await handleTabRemoved(attachTabId);
    } else if (job.alreadyInjected) {
      if (job.timeoutAt && Date.now() >= job.timeoutAt - 100) {
        await fallbackActive(
          job,
          'unknown_error',
          'The claim timed out before the storefront finished. Check the tab, then choose Recheck & resume.',
          { focus: true },
        );
      } else {
        // The content script may still be running in the tab; keep watching it.
        await armFromState();
      }
    } else {
      await armFromState();
      void attachExistingActive(job, attachTabId).catch(() => {});
    }
  } else {
    await armFromState();
  }
}

/**
 * Called once after the storage schema is initialized. Recovers any queue or
 * claiming placeholders left behind by a suspended service worker.
 */
export function ensureClaimManagerReady() {
  if (!readyPromise) {
    readyPromise = recoverClaims().catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

// Exported for targeted tests of the pure ordering/message helpers.
export const __test__ = {
  randomDelay,
  classifyNonAllowedUrl,
  missingOptionalOrigins,
  getClaimOriginsForTest: (platform) => getOptionalOrigins(platform),
};
