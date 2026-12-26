/**
 * GiftDrop — dashboard application.
 *
 * State lives in chrome.storage.local and is mutated only through the service
 * worker. This module renders the library, control sidebar, Dynamic Island
 * dialogs and toasts, and sends user intents as runtime messages.
 */

import {
  PLATFORM_IDS,
  PLATFORMS,
  SCAN_INTERVALS,
  DEFAULT_SETTINGS,
  DEFAULT_PROFILE,
  DEFAULT_SCANNER_STATE,
  DEFAULT_CLAIM_QUEUE,
  GAME_STATUSES,
  sanitizeSettings,
  sanitizePlatforms,
  sanitizeProfile,
  sanitizeScannerState,
  sanitizeClaimQueue,
  getOptionalOrigins,
  isAllowedClaimUrl,
  claimReasonMeta,
  formatMoney,
  cleanDisplayName,
} from '../../shared/constants.js';
import { initEffects, supernovaBurst } from './effects.js';
import { createIsland } from './island.js';

// ---------------------------------------------------------------------------
// Constants & tiny helpers
// ---------------------------------------------------------------------------

const STORAGE_KEYS = ['userProfile', 'settings', 'platforms', 'games', 'history', 'scannerState', 'claimQueue'];
const TOGGLE_SETTINGS = new Set(['autoScan', 'autoClaim', 'notifications', 'includeDlc', 'demoMode']);
const FALLBACK_COVER_ASSET = 'assets/covers/fallback.svg';
const URGENT_MS = 6 * 60 * 60 * 1000;
const PLATFORM_ORDER = ['epic', 'steam', 'xbox', 'gog'];

const ICON = {
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.8-3.3M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.8 3.3M20 20v-4h-4"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.2 2.8 19.5h18.4L12 4.2Z"/><path d="M12 9.4v4.3M12 16.6h.01"/></svg>`,
  shieldCheck: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 10 4.1-1.8 7-5.6 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/><path d="M4 12h16" opacity=".45"/></svg>`,
  pencil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 20 4.2-1 10.5-10.5a2.3 2.3 0 0 0-3.2-3.2L5 15.8 4 20Z"/><path d="m14 6.2 3.3 3.3"/></svg>`,
  checkCircle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.2 2.5 2.5 5.1-5.2"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 4.8L18.5 9.7l-4.6 1.9L12 16.5l-1.9-4.9-4.6-1.9 4.6-1.9L12 3Z"/><path d="m18.5 15 .8 2.1 2 .8-2 .8-.8 2.1-.8-2.1-2-.8 2-.8.8-2.1Z"/></svg>`,
  external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v8H4v-8M2 7h20v5H2zM12 7v13"/><path d="M12 7c-2.5 0-4.5-1-4.5-2.5S9.5 2.5 12 7Zm0 0c2.5 0 4.5-1 4.5-2.5S14.5 2.5 12 7Z"/></svg>`,
  skip: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/></svg>`,
  restore: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 1 1 2.3 6.3"/><path d="M4 5v6h6"/></svg>`,
  startup: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.4 6.8a8 8 0 1 0 11.2 0"/></svg>`,
  windowIcon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9h18M7 6.8h.01M10 6.8h.01"/></svg>`,
  store: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l1 12H4L5 8Z"/><path d="M9 9V6.5a3 3 0 0 1 6 0V9"/></svg>`,
  zap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8Z"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>`,
};

const els = {
  app: document.getElementById('app'),
  headerStatus: document.getElementById('headerStatus'),
  librarySubtitle: document.getElementById('librarySubtitle'),
  libraryFrame: document.getElementById('libraryFrame'),
  scanBeam: document.getElementById('scanBeam'),
  gameGrid: document.getElementById('gameGrid'),
  emptyState: document.getElementById('emptyState'),
  modeChip: document.getElementById('modeChip'),
  cardCount: document.getElementById('cardCount'),
  cardCountLabel: document.getElementById('cardCountLabel'),
  profilePanel: document.getElementById('profilePanel'),
  platformsPanel: document.getElementById('platformsPanel'),
  scannerPanel: document.getElementById('scannerPanel'),
  toastStack: document.getElementById('toastStack'),
  islandBackdrop: document.getElementById('islandBackdrop'),
  island: document.getElementById('island'),
};

const state = {
  loaded: false,
  userProfile: sanitizeProfile(DEFAULT_PROFILE),
  settings: sanitizeSettings(DEFAULT_SETTINGS),
  platforms: sanitizePlatforms({}),
  games: [],
  history: [],
  scannerState: sanitizeScannerState(DEFAULT_SCANNER_STATE),
  claimQueue: sanitizeClaimQueue(DEFAULT_CLAIM_QUEUE),
  auth: {},
  permissions: null,
  authLoaded: false,
};

const ui = {
  profileEditing: false,
  profileSaving: false,
  claimPending: null,
  scanRequest: false,
  platformPending: null,
  settingPending: null,
  openGameId: null,
};

let island = null;
let lastAuthAt = 0;
let authRefreshing = false;

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => {
    if (ch === '&') return '&amp;';
    if (ch === '<') return '&lt;';
    if (ch === '>') return '&gt;';
    if (ch === '"') return '&quot;';
    return '&#39;';
  });
}

/**
 * Resolve a bundled asset to an absolute chrome-extension:// URL. Absolute
 * URLs matter for custom-property masks (`--logo: url(...)`) and for images
 * that may be rendered inside dialogs, so relative paths never depend on
 * which stylesheet consumes them.
 */
function assetUrl(path) {
  const fallback = chrome.runtime.getURL(FALLBACK_COVER_ASSET);
  const value = String(path == null ? '' : path).trim();
  if (!value) return fallback;
  if (/^https?:\/\//i.test(value)) return value;
  let local = '';
  if (value.startsWith('assets/')) local = value;
  else if (value.startsWith('../assets/')) local = value.slice(3);
  else if (value.startsWith('./assets/')) local = value.slice(2);
  if (local) {
    try {
      return chrome.runtime.getURL(local);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function safeExternalUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function getSettings() {
  return sanitizeSettings(state.settings || DEFAULT_SETTINGS);
}
function getPlatforms() {
  return sanitizePlatforms(state.platforms || {});
}
function getScanner() {
  return sanitizeScannerState(state.scannerState || DEFAULT_SCANNER_STATE);
}
function getQueue() {
  return sanitizeClaimQueue(state.claimQueue || DEFAULT_CLAIM_QUEUE);
}
function getProfile() {
  return sanitizeProfile(state.userProfile || DEFAULT_PROFILE);
}

function isScanningVisual() {
  return Boolean(ui.scanRequest || getScanner().isScanning);
}

// ---------------------------------------------------------------------------
// Time & status formatting
// ---------------------------------------------------------------------------

const STAMP_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const FULL_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function formatStamp(ts) {
  const value = Number(ts) || 0;
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return STAMP_FORMAT.format(date);
}

function formatExpiryFull(ts) {
  const value = Number(ts) || 0;
  if (!value) return 'Unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return FULL_FORMAT.format(date);
}

function formatCountdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return '<1m left';
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

function timeAgo(ts, now = Date.now()) {
  const value = Number(ts) || 0;
  if (!value) return 'not yet';
  const diff = Math.max(0, now - value);
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)}d ago`;
  return formatStamp(value);
}

function listNames(ids) {
  const names = ids.map((id) => PLATFORMS[id]?.shortName || id);
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function platformName(id) {
  return PLATFORMS[id]?.name || id || 'store';
}

function hostsFromOrigins(origins) {
  return (Array.isArray(origins) ? origins : [])
    .map((origin) => String(origin || '').replace(/^https?:\/\//i, '').replace(/\/\*$/, '').replace(/\/$/, ''))
    .filter(Boolean)
    .join(', ');
}

function logoStyle(platformId) {
  const logo = assetUrl(PLATFORMS[platformId]?.logo || 'assets/logos/epic.svg');
  return `--logo: url('${esc(logo)}')`;
}

function missingOriginsFor(platformId) {
  const info = state.permissions && state.permissions[platformId];
  if (info && Array.isArray(info.missingOrigins)) return info.missingOrigins.slice();
  return getOptionalOrigins(platformId);
}

function missingPlatformsCount() {
  return PLATFORM_ORDER.filter((id) => missingOriginsFor(id).length > 0).length;
}

function errorSummary() {
  const errors = getScanner().errors;
  if (!errors.length) return '';
  return errors
    .slice(0, 2)
    .map((entry) => {
      const who = entry.platform === 'scanner' ? 'Scanner' : platformName(entry.platform);
      return `${who}: ${entry.message}`;
    })
    .join(' · ');
}

// ---------------------------------------------------------------------------
// Library selectors
// ---------------------------------------------------------------------------

function findGame(gameId) {
  return (state.games || []).find((game) => game && game.id === gameId) || null;
}

function isVisibleGame(game, now = Date.now()) {
  if (!game || !game.id) return false;
  const settings = getSettings();
  const platforms = getPlatforms();
  if (!platforms[game.platform]?.enabled) return false;
  if (Boolean(game.demo) !== Boolean(settings.demoMode)) return false;
  return Number(game.expiresAt) > now;
}

function visibleGames(now = Date.now()) {
  return (Array.isArray(state.games) ? state.games : [])
    .filter((game) => isVisibleGame(game, now))
    .sort((a, b) => Number(a.expiresAt) - Number(b.expiresAt) || String(a.id).localeCompare(String(b.id)));
}

function autoClaimHint(settings, scanner, queue, now, scanning) {
  if (!settings.autoClaim) return { text: 'Off — claim manually from each card.', cls: '' };
  const active = queue.active;
  if (active) {
    if (active.demo) {
      return { text: active.trigger === 'manual' ? 'Manual demo claim is running (simulated).' : 'Simulating the next queued claim…', cls: 'setting-hint--armed' };
    }
    if (active.trigger === 'manual') return { text: 'Paused while your manual claim runs.', cls: '' };
    return { text: 'Working in a background tab — one drop at a time.', cls: 'setting-hint--armed' };
  }
  if (scanning) return { text: 'Armed — starts as soon as this scan finishes.', cls: 'setting-hint--scanning' };
  if (queue.pending.length) {
    const waitMs = Math.max(0, (Number(queue.nextRunAt) || now) - now);
    const seconds = Math.max(1, Math.ceil(waitMs / 1000));
    return { text: `Next claim in ~${seconds}s · ${queue.pending.length} queued`, cls: 'setting-hint--armed' };
  }
  const available = visibleGames(now).filter((game) => game.status === 'available').length;
  return {
    text: available ? 'Armed — ready for available drops.' : 'Armed — new drops will claim automatically.',
    cls: 'setting-hint--armed',
  };
}

// ---------------------------------------------------------------------------
// Toasts & messaging
// ---------------------------------------------------------------------------

const TOAST_ICON = {
  info: ICON.zap,
  success: ICON.checkCircle,
  warning: ICON.alert,
  error: ICON.alert,
};

function dismissToast(node) {
  if (!node || node.classList.contains('is-leaving')) return;
  if (node._timer) window.clearTimeout(node._timer);
  node._timer = 0;
  node.classList.add('is-leaving');
  window.setTimeout(() => node.remove(), 240);
}

function toast(message, { tone = 'info', duration = 4200, html = false } = {}) {
  if (!message) return;
  while (els.toastStack.children.length >= 4) {
    els.toastStack.firstElementChild?.remove();
  }
  const node = document.createElement('div');
  const safeTone = Object.prototype.hasOwnProperty.call(TOAST_ICON, tone) ? tone : 'info';
  node.className = `toast toast--${safeTone}`;
  node.dataset.action = 'dismiss-toast';
  node.setAttribute('role', safeTone === 'error' ? 'alert' : 'status');
  node.innerHTML = `<span class="toast-icon">${TOAST_ICON[safeTone]}</span><div class="toast-text">${html ? message : esc(message)}</div>`;
  els.toastStack.appendChild(node);
  node._timer = window.setTimeout(() => dismissToast(node), duration);
}

async function send(type, payload) {
  try {
    const response = await chrome.runtime.sendMessage({ type, payload });
    if (!response || typeof response !== 'object') {
      return { ok: false, error: 'no_response', message: 'GiftDrop did not respond. Try reopening the dashboard.' };
    }
    return response;
  } catch (error) {
    const raw = String(error && error.message ? error.message : error || '');
    const invalidated = /Extension context invalidated|message port closed|Receiving end does not exist/i.test(raw);
    return {
      ok: false,
      error: 'runtime_error',
      message: invalidated
        ? 'GiftDrop was reloaded. Close this tab and open the extension again.'
        : raw || 'Could not reach the GiftDrop service worker.',
    };
  }
}

// ---------------------------------------------------------------------------
// Header + library rendering
// ---------------------------------------------------------------------------

function renderHeader() {
  const scanner = getScanner();
  const platforms = getPlatforms();
  const enabled = PLATFORM_ORDER.filter((id) => platforms[id].enabled);
  const scanning = isScanningVisual();
  const now = Date.now();
  let orb = 'status-orb--idle';
  let modifier = '';
  let text = '';

  if (scanning) {
    orb = 'status-orb--scanning';
    modifier = 'header-status--scanning';
    text = `Scanning <b>${esc(listNames(enabled) || 'storefronts')}</b>…`;
  } else if (!scanner.lastScanAt) {
    text = 'Not scanned yet · ready when you are';
  } else {
    const ago = esc(timeAgo(scanner.lastScanAt, now));
    if (scanner.lastScanStatus === 'success') {
      orb = 'status-orb--ok';
      text = `Last scan <b>${ago}</b> · up to date`;
    } else if (scanner.lastScanStatus === 'partial') {
      orb = 'status-orb--partial';
      modifier = 'header-status--partial';
      text = `Last scan <b>${ago}</b> · some feeds missed`;
    } else if (scanner.lastScanStatus === 'error') {
      orb = 'status-orb--error';
      modifier = 'header-status--error';
      text = `Last scan <b>${ago}</b> · feeds unavailable`;
    } else {
      orb = 'status-orb--ok';
      text = `Last scan <b>${ago}</b>`;
    }
  }

  els.headerStatus.className = `header-status ${modifier}`.trim();
  els.headerStatus.innerHTML = `<span class="status-orb ${orb}"></span><span class="header-status-text">${text}</span>`;
  const summary = scanning ? '' : errorSummary();
  if (summary) els.headerStatus.title = summary;
  else els.headerStatus.removeAttribute('title');
}

function cardInner(game, now) {
  const platform = PLATFORMS[game.platform] || { shortName: game.platform, name: game.platform };
  const status = GAME_STATUSES[game.status] ? game.status : 'available';
  const statusLabel = GAME_STATUSES[status].label;
  const remaining = Number(game.expiresAt) - now;
  const urgent = remaining > 0 && remaining <= URGENT_MS;
  const original = game.originalPriceFormatted || formatMoney(game.originalPrice || 0, game.currency || 'USD');
  const settings = getSettings();
  const queue = getQueue();
  const queueIndex = queue.pending.findIndex((item) => item.gameId === game.id);

  let progress = '';
  if (status === 'claiming') {
    const message = game.lastProgress?.message || (game.demo ? 'Simulating the claim in demo mode…' : 'Running the claim in the storefront tab…');
    progress = `<div class="card-progress"><span class="mini-spinner" aria-hidden="true"></span><span>${esc(message)}</span></div>`;
  } else if (status === 'action_required') {
    const label = claimReasonMeta(game.actionReason).label;
    progress = `<div class="card-progress card-progress--warning">${ICON.alert}<span>${esc(label)} · open details</span></div>`;
  } else if (status === 'available' && queueIndex >= 0 && settings.autoClaim) {
    progress = `<div class="card-progress card-progress--queued"><span class="queue-dot" aria-hidden="true"></span><span>Auto-claim queue · #${queueIndex + 1}</span></div>`;
  }

  return `
    <div class="card-cover-wrap">
      <img class="card-cover" src="${esc(assetUrl(game.cover))}" alt="" draggable="false" data-fallback="no" />
      <div class="card-top-row">
        <span class="platform-badge" style="${logoStyle(game.platform)}">
          <span class="logo-mask" aria-hidden="true"></span>${esc(platform.shortName || platform.name)}
        </span>
        <span class="status-badge status-badge--${status}" data-status="${status}">${esc(statusLabel)}</span>
      </div>
      <span class="card-expiry ${urgent ? 'is-urgent' : ''}" title="Offer ends ${esc(formatExpiryFull(game.expiresAt))}">
        ${ICON.clock}<span class="card-expiry-text">${esc(formatCountdown(remaining))}</span>
      </span>
    </div>
    <div class="card-body">
      <h3 class="card-title" title="${esc(game.title)}">${esc(game.title)}</h3>
      <div class="card-meta-row">
        <span class="card-free">FREE</span>
        <span class="card-original" title="Original price">${esc(original)}</span>
        <span class="card-open-hint">Details ${ICON.arrowRight}</span>
      </div>
      ${progress}
    </div>`;
}

function emptyStateMarkup() {
  const scanner = getScanner();
  const platforms = getPlatforms();
  const settings = getSettings();
  const scanning = isScanningVisual();
  const now = Date.now();
  const enabled = PLATFORM_ORDER.filter((id) => platforms[id].enabled);
  const visual = `
    <div class="empty-visual" aria-hidden="true">
      <div class="empty-glow"></div>
      <div class="empty-ring"></div>
      <div class="empty-planet"></div>
      <div class="empty-moon"></div>
    </div>`;

  let title = '';
  let body = '';
  let actions = '';
  let hint = '';

  if (scanning) {
    title = 'Scanning the galaxy…';
    body = `Checking ${listNames(enabled) || 'your enabled stores'} for paid games that are temporarily 100% off. Cached cards stay right here while we look.`;
  } else if (!enabled.length) {
    title = 'Every store is parked.';
    body = 'Switch on Epic Games, Steam, Xbox or GOG in the sidebar to bring free drops into orbit.';
    actions = `<button type="button" class="btn btn--ghost" data-action="open-settings">${ICON.sliders}<span>Open settings</span></button>`;
  } else if (!scanner.lastScanAt && scanner.lastScanStatus === 'idle') {
    title = 'Your first orbit starts here.';
    body = `Run a scan to check ${listNames(enabled)} for paid games that are temporarily 100% off. Only genuine giveaways with an end time make the cut.`;
    actions = `
      <button type="button" class="btn btn--violet btn--wide" data-action="scan-now">${ICON.refresh}<span>Scan now</span></button>
      <button type="button" class="btn btn--ghost" data-action="open-settings">${ICON.sparkles}<span>Try demo mode</span></button>`;
  } else if (scanner.lastScanStatus === 'error' || scanner.lastScanStatus === 'partial') {
    title = 'The feeds went quiet.';
    body = 'Nothing was removed from your library — cached drops are kept whenever a storefront feed is unavailable. Check your connection and try again in a moment.';
    actions = `
      <button type="button" class="btn btn--violet btn--wide" data-action="scan-now">${ICON.refresh}<span>Try scanning again</span></button>
      <button type="button" class="btn btn--ghost" data-action="open-settings">${ICON.sliders}<span>Open settings</span></button>`;
    if (scanner.errors.length) hint = errorSummary();
  } else {
    title = 'No paid giveaways in orbit right now.';
    body = `We checked ${listNames(enabled)}. Free-to-play games, demos, betas and expired offers stay out. New drops will show up after the next scan.`;
    actions = `
      <button type="button" class="btn btn--violet btn--wide" data-action="scan-now">${ICON.refresh}<span>Scan again</span></button>
      <button type="button" class="btn btn--ghost" data-action="open-settings">${ICON.sparkles}<span>Explore demo mode</span></button>`;
    if (scanner.errors.length) {
      hint = errorSummary();
    } else if (!settings.demoMode) {
      hint = 'Live feeds only list 100% off paid games with a verified end time. Demo mode in More Settings shows nine original sample drops.';
    }
  }

  return `${visual}<h3>${esc(title)}</h3><p>${esc(body)}</p>${actions ? `<div class="empty-actions">${actions}</div>` : ''}${hint ? `<div class="empty-hint">${ICON.alert}<span>${esc(hint)}</span></div>` : ''}`;
}

function renderLibrary() {
  const now = Date.now();
  const settings = getSettings();
  const scanner = getScanner();
  const scanning = isScanningVisual();
  const visible = visibleGames(now);

  els.librarySubtitle.textContent = settings.demoMode
    ? 'Previewing original sample games. Claims are simulated — no storefront tabs or accounts are touched.'
    : 'Temporarily 100% off paid games, gathered from your enabled stores.';
  els.modeChip.hidden = !settings.demoMode;
  els.modeChip.textContent = 'Demo library';
  els.cardCount.textContent = String(visible.length);
  els.cardCountLabel.textContent = visible.length === 1 ? 'drop in orbit' : 'drops in orbit';
  els.libraryFrame.setAttribute('aria-busy', scanning ? 'true' : 'false');
  els.scanBeam.hidden = !scanning;
  if (scanning) {
    const travel = Math.max(140, els.libraryFrame.clientHeight - 6);
    els.scanBeam.style.setProperty('--scan-travel', `${travel}px`);
  }

  const existing = new Map();
  for (const node of Array.from(els.gameGrid.children)) {
    if (node instanceof HTMLElement && node.dataset.gameId) existing.set(node.dataset.gameId, node);
  }
  const keep = new Set();

  for (const game of visible) {
    keep.add(game.id);
    const status = GAME_STATUSES[game.status] ? game.status : 'available';
    let card = existing.get(game.id);
    const isNew = !card;
    if (!card) {
      card = document.createElement('article');
      card.dataset.gameId = game.id;
      card.setAttribute('role', 'listitem');
      card.setAttribute('tabindex', '0');
      card.setAttribute('data-action', 'open-game');
    }
    card.className = `game-card status-${status}${isNew ? ' is-entering' : ''}`;
    card.dataset.gameId = game.id;
    card.dataset.status = status;
    card.setAttribute('aria-label', `${game.title} on ${platformName(game.platform)}. ${GAME_STATUSES[status].label}. ${formatCountdown(Number(game.expiresAt) - now)}. Open details.`);
    card.innerHTML = cardInner(game, now);
    els.gameGrid.appendChild(card);
    if (isNew) {
      window.setTimeout(() => card.classList.remove('is-entering'), 650);
    }
  }

  for (const [id, node] of existing) {
    if (!keep.has(id)) node.remove();
  }

  const isEmpty = visible.length === 0;
  els.gameGrid.hidden = isEmpty;
  els.emptyState.hidden = !isEmpty;
  if (isEmpty) {
    els.emptyState.className = `empty-state${scanning ? ' empty-state--scanning' : ''}`;
    els.emptyState.innerHTML = emptyStateMarkup();
  } else {
    els.emptyState.innerHTML = '';
  }
}

// ---------------------------------------------------------------------------
// Sidebar — profile
// ---------------------------------------------------------------------------

function initialsFor(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'G';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function renderProfilePanel() {
  const profile = getProfile();

  if (ui.profileEditing) {
    els.profilePanel.innerHTML = `
      <div class="panel-head">
        <p class="panel-kicker">Profile</p>
        <span class="panel-note">Stored on this device</span>
      </div>
      <form id="profileForm" class="profile-form" autocomplete="off" novalidate>
        <label class="profile-form-label" for="profileNameInput">Display name</label>
        <input id="profileNameInput" class="text-input" name="displayName" type="text" maxlength="40" required
          value="${esc(profile.displayName)}" placeholder="e.g. Nova" aria-label="Display name" />
        <div class="profile-form-actions">
          <button type="submit" class="btn btn--violet btn--sm" ${ui.profileSaving ? 'disabled' : ''}>${ui.profileSaving ? '<span class="btn-spinner-ring"></span>Saving…' : `${ICON.checkCircle}<span>Save name</span>`}</button>
          <button type="button" class="link-btn" data-action="cancel-profile">Cancel</button>
          <button type="button" class="link-btn link-btn--right" data-action="reset-profile" title="Use the Chrome profile again, or reset to the local guest name">${ICON.restore}<span>Use Chrome profile</span></button>
        </div>
      </form>`;
    return;
  }

  const sourceLabel = profile.source === 'chrome' ? 'Chrome' : profile.source === 'custom' ? 'Custom' : 'Local';
  let sub = '';
  if (profile.email) sub = profile.email;
  else if (profile.source === 'chrome') sub = 'Chrome profile';
  else if (profile.source === 'custom') sub = 'Custom display name · stored on this device';
  else sub = 'Local guest profile · Chrome sign-in not found';

  els.profilePanel.innerHTML = `
    <div class="profile-view">
      <div class="avatar" aria-hidden="true">
        <span>${esc(initialsFor(profile.displayName))}</span>
        <span class="avatar-ring"></span>
        <span class="avatar-dot"></span>
      </div>
      <div class="profile-info">
        <div class="profile-name-row">
          <h2 class="profile-name" title="${esc(profile.displayName)}">${esc(profile.displayName)}</h2>
          <span class="profile-badge">${esc(sourceLabel)}</span>
        </div>
        <p class="profile-sub" title="${esc(sub)}">${esc(sub)}</p>
      </div>
      <button type="button" class="icon-btn" data-action="edit-profile" aria-label="Edit display name" title="Edit display name">${ICON.pencil}</button>
    </div>`;
}

// ---------------------------------------------------------------------------
// Sidebar — platform toggles
// ---------------------------------------------------------------------------

const AUTH_LABELS = {
  logged_in: 'Signed in',
  logged_out: 'Not signed in',
  unknown: 'Sign-in unknown',
  checking: 'Checking sign-in…',
};

function renderPlatformsPanel() {
  const platforms = getPlatforms();
  const enabledCount = PLATFORM_ORDER.filter((id) => platforms[id].enabled).length;
  const rows = PLATFORM_ORDER.map((id) => {
    const meta = PLATFORMS[id];
    const on = Boolean(platforms[id].enabled);
    const authEntry = state.auth && state.auth[id];
    const authStatus = authEntry?.status || (state.authLoaded ? 'unknown' : 'checking');
    const authLabel = AUTH_LABELS[authStatus] || AUTH_LABELS.unknown;
    const pending = ui.platformPending === id;
    return `
      <div class="platform-row ${on ? '' : 'platform-row--off'}" data-platform-row="${id}">
        <span class="platform-logo" style="--p-color: ${esc(meta.brandColor)}; --p-rgb: ${esc(meta.brandRgb)}; ${logoStyle(id)}" aria-hidden="true">
          <span class="logo-mask"></span>
        </span>
        <div class="platform-meta">
          <span class="platform-name">${esc(meta.name)}</span>
          <span class="login-state" title="Login status is read locally from Chrome cookies — no cookie values leave this device.">
            <span class="login-dot login-dot--${esc(authStatus)}" aria-hidden="true"></span>
            <span>${esc(authLabel)}</span>
          </span>
        </div>
        <button type="button" class="toggle" role="switch" aria-checked="${on ? 'true' : 'false'}"
          data-action="toggle-platform" data-platform="${id}" aria-label="${esc(meta.name)} storefront: ${on ? 'on' : 'off'}. Toggle scanning and visibility."
          title="${on ? 'On — scan & show. Turn off to hide & stop.' : 'Off — hidden & stopped. Turn on to scan & show.'}"
          ${pending ? 'disabled' : ''}>
          <span class="toggle-thumb"></span>
        </button>
      </div>`;
  }).join('');

  els.platformsPanel.innerHTML = `
    <div class="panel-head">
      <p class="panel-kicker">Storefronts</p>
      <span class="panel-note">${enabledCount} of ${PLATFORM_ORDER.length} on</span>
    </div>
    <div class="platform-list" role="group" aria-label="Storefront toggles">${rows}</div>`;
}

// ---------------------------------------------------------------------------
// Sidebar — scanner & settings
// ---------------------------------------------------------------------------

function queueStripMarkup(settings, queue, now) {
  if (queue.active) {
    const game = findGame(queue.active.gameId);
    const title = game?.title || 'Game';
    let step = game?.lastProgress?.message || '';
    if (!step) {
      if (queue.active.demo) step = 'Simulated claim in progress';
      else if (queue.active.tabId != null) step = 'Running in the storefront tab';
      else step = 'Opening the storefront tab';
    }
    return `<div class="queue-strip" data-queue-active><span class="mini-spinner" aria-hidden="true"></span><span class="queue-strip-text"><b>${esc(title)}</b> · ${esc(step)}</span></div>`;
  }
  if (settings.autoClaim && queue.pending.length) {
    const waitMs = Math.max(0, (Number(queue.nextRunAt) || now) - now);
    const seconds = Math.max(1, Math.ceil(waitMs / 1000));
    return `<div class="queue-strip queue-strip--pending"><span class="queue-strip-text"><b>${queue.pending.length}</b> ${queue.pending.length === 1 ? 'drop' : 'drops'} queued · <span data-queue-next>Next in ~${seconds}s</span></span></div>`;
  }
  return '';
}

function renderScannerPanel() {
  const settings = getSettings();
  const scanner = getScanner();
  const queue = getQueue();
  const now = Date.now();
  const scanning = isScanningVisual();
  const hours = settings.scanIntervalHours;
  const hint = autoClaimHint(settings, scanner, queue, now, scanning);
  const pendingKey = ui.settingPending;

  const lastText = scanner.lastScanAt ? formatStamp(scanner.lastScanAt) : 'Never';
  let nextAt = scanner.nextScanAt;
  if (!nextAt && settings.autoScan && scanner.lastScanAt) nextAt = scanner.lastScanAt + hours * 60 * 60 * 1000;
  const nextText = scanning ? 'Scanning now…' : settings.autoScan ? (nextAt ? formatStamp(nextAt) : 'After first scan') : 'Off';
  const errors = !scanning && scanner.errors.length
    ? `<div class="scan-error" role="alert">${ICON.alert}<span>${esc(errorSummary())}</span></div>`
    : '';

  const segments = SCAN_INTERVALS.map((h) => {
    const active = h === hours;
    return `<button type="button" class="segment ${active ? 'is-active' : ''}" data-action="set-interval" data-hours="${h}" aria-pressed="${active ? 'true' : 'false'}" title="Scan every ${h} hour${h > 1 ? 's' : ''}">${h}h</button>`;
  }).join('');

  const missingCount = missingPlatformsCount();
  const moreBadge = missingCount > 0
    ? `<span class="more-badge" title="${missingCount} storefront${missingCount > 1 ? 's need' : ' needs'} site access for claims">${missingCount}</span>`
    : '';

  els.scannerPanel.innerHTML = `
    <button type="button" class="scan-button ${scanning ? 'is-scanning' : ''}" data-action="scan-now"
      ${scanning ? 'disabled aria-busy="true"' : ''} aria-label="${scanning ? 'Scanning storefronts' : 'Scan storefronts now'}">
      <span class="scan-button-icon" aria-hidden="true">${ICON.refresh}</span>
      <span class="scan-button-label">${scanning ? 'Scanning<span class="scan-button-ellipsis">...</span>' : 'Scan stores now'}</span>
    </button>
    ${errors}
    <div class="interval-block ${settings.autoScan ? '' : 'is-off'}">
      <div class="interval-head">
        <span class="interval-title">Auto-Scan</span>
        <div class="interval-head-right">
          <span class="interval-caption">${settings.autoScan ? `Every ${hours}h` : 'Off'}</span>
          <button type="button" class="toggle toggle--sm" role="switch" aria-checked="${settings.autoScan ? 'true' : 'false'}"
            data-action="toggle-setting" data-setting="autoScan" aria-label="Toggle Auto-Scan" title="Automatically scan for new drops on a schedule"
            ${pendingKey === 'autoScan' ? 'disabled' : ''}>
            <span class="toggle-thumb"></span>
          </button>
        </div>
      </div>
      <div class="segmented" role="group" aria-label="Auto-Scan interval">${segments}</div>
    </div>
    <div class="scan-times">
      <div class="scan-time"><span class="scan-time-label">Last scan</span><span class="scan-time-value" title="${esc(scanner.lastScanAt ? formatExpiryFull(scanner.lastScanAt) : 'No scan has run yet')}">${esc(lastText)}</span></div>
      <div class="scan-time"><span class="scan-time-label">Next scan</span><span class="scan-time-value" title="${esc(nextAt && settings.autoScan ? formatExpiryFull(nextAt) : settings.autoScan ? 'Scheduled after the first scan' : 'Auto-Scan is off')}">${esc(nextText)}</span></div>
    </div>
    <div class="setting-row">
      <div class="setting-text">
        <span class="setting-label">Auto-Claim</span>
        <span class="setting-hint ${hint.cls}" data-auto-hint>${esc(hint.text)}</span>
      </div>
      <button type="button" class="toggle" role="switch" aria-checked="${settings.autoClaim ? 'true' : 'false'}"
        data-action="toggle-setting" data-setting="autoClaim" aria-label="Toggle Auto-Claim" title="Claim available drops automatically, one at a time, in a background tab"
        ${pendingKey === 'autoClaim' ? 'disabled' : ''}>
        <span class="toggle-thumb"></span>
      </button>
    </div>
    ${queueStripMarkup(settings, queue, now)}
    <div class="runmode-block">
      <div class="runmode-head">
        <span class="runmode-title">Run Mode</span>
        <span class="runmode-caption">Auto-Scan timing</span>
      </div>
      <div class="runmode-options" role="group" aria-label="Run Mode">
        <button type="button" class="runmode-btn ${settings.runMode === 'browser_startup' ? 'is-active' : ''}" data-action="set-runmode" data-mode="browser_startup" aria-pressed="${settings.runMode === 'browser_startup' ? 'true' : 'false'}" title="Run Auto-Scan at browser startup">${ICON.startup}<span>Browser startup</span></button>
        <button type="button" class="runmode-btn ${settings.runMode === 'on_open' ? 'is-active' : ''}" data-action="set-runmode" data-mode="on_open" aria-pressed="${settings.runMode === 'on_open' ? 'true' : 'false'}" title="Run Auto-Scan when the dashboard opens">${ICON.windowIcon}<span>On dashboard open</span></button>
      </div>
    </div>
    <button type="button" class="more-button" data-action="open-settings" aria-label="Open More Settings and Permissions">
      <span class="more-button-left">${ICON.sliders}<span>More Settings &amp; Permissions</span></span>
      <span class="more-button-right">${moreBadge}${ICON.chevronRight}</span>
    </button>`;
}

// ---------------------------------------------------------------------------
// Dynamic Island — Game Details
// ---------------------------------------------------------------------------

function gameCallout(game, { status, queueIndex, missingOrigins }) {
  const settings = getSettings();

  if (status === 'claiming') {
    const message = game.lastProgress?.message || (game.demo ? 'Simulating the claim in demo mode…' : 'Running the claim in the storefront tab…');
    return `
      <div class="callout callout--info" role="status">
        <div class="callout-icon"><span class="callout-spinner" aria-hidden="true"></span></div>
        <div>
          <strong>${game.demo ? 'Simulated claim in progress' : 'Claim in progress'}</strong>
          <p>${esc(message)}</p>
          <small>${game.demo ? 'Demo mode never opens a real storefront tab.' : 'Keep the storefront tab open. If you close it, this card returns to Available.'}</small>
        </div>
      </div>`;
  }

  if (status === 'claimed') {
    const when = game.claimedAt ? ` ${formatStamp(game.claimedAt)}` : '';
    const method = game.claimMethod === 'auto' ? 'Auto-Claim' : 'a manual claim';
    return `
      <div class="callout callout--success">
        <div class="callout-icon">${ICON.checkCircle}</div>
        <div>
          <strong>In your library</strong>
          <p>${esc(game.title)} was claimed${esc(when)}${game.demo ? ' in demo mode' : ''}.</p>
          <small>${game.demo ? 'Simulated claim — no real storefront account was changed.' : `Claimed via ${method}. This drop stays in your library history after the giveaway timer ends.`}</small>
        </div>
      </div>`;
  }

  if (status === 'skipped') {
    return `
      <div class="callout callout--muted">
        <div class="callout-icon">${ICON.skip}</div>
        <div>
          <strong>Skipped</strong>
          <p>This drop is hidden from Auto-Claim and stayed out of your history.</p>
          <small>Restore it any time before the timer runs out.</small>
        </div>
      </div>`;
  }

  if (status === 'action_required') {
    const reason = game.actionReason || 'unknown_error';
    const meta = claimReasonMeta(reason);
    let small = 'Check the storefront tab, then resume or reset this card.';
    if (reason === 'permission_required') {
      small = missingOrigins.length
        ? `Still needed: ${hostsFromOrigins(missingOrigins)}. The Allow button asks Chrome for that storefront access.`
        : 'Site access is allowed now — choose Recheck & resume to continue.';
    } else if (reason === 'login_required' || reason === 'two_factor_required' || reason === 'captcha_required' || reason === 'age_gate') {
      small = game.demo
        ? 'Demo mode: choose Recheck & resume to simulate clearing this blocker.'
        : 'Finish this step in the storefront tab. GiftDrop watches for the page to clear, then resumes automatically (up to 3 times).';
    } else if (reason === 'external_page') {
      small = 'GiftDrop does not run scripts on external pages. Finish in the open tab if it is safe, or resume after returning to the store page.';
    } else if (reason === 'paid_total') {
      small = 'The claim was stopped before any order was placed. Double-check the price in the storefront tab before continuing.';
    } else if (reason === 'dom_mismatch') {
      small = 'You can finish manually in the storefront tab, or resume to try this page again.';
    }
    return `
      <div class="callout callout--warning" role="alert">
        <div class="callout-icon">${ICON.alert}</div>
        <div>
          <strong>${esc(meta.title)}</strong>
          <p>${esc(game.claimError || meta.detail)}</p>
          <small>${esc(small)}</small>
        </div>
      </div>`;
  }

  let note = '';
  if (game.demo) {
    note = 'Demo mode: this is a simulated claim — no real tab or storefront account is touched.';
  } else if (!settings.autoClaim) {
    note = 'Auto-Claim is off, so claim this one yourself before the timer runs out.';
  } else if (queueIndex >= 0) {
    note = `Queued for Auto-Claim at position ${queueIndex + 1}.`;
  } else {
    note = 'Auto-Claim is armed and will pick this drop up automatically.';
  }
  return `
    <div class="callout callout--info">
      <div class="callout-icon">${ICON.zap}</div>
      <div>
        <strong>${game.demo ? 'Sample drop · demo mode' : 'Temporary 100% off'}</strong>
        <p>This paid game is free to keep until ${esc(formatExpiryFull(game.expiresAt))}. After that it returns to its regular price.</p>
        <small>${esc(note)}</small>
      </div>
    </div>`;
}

function gameActions(game, { status, busy, missingOrigins }) {
  const id = esc(game.id);
  if (status === 'claiming') {
    return `<button type="button" class="btn btn--spinner btn--wide" disabled aria-busy="true"><span class="btn-spinner-ring" aria-hidden="true"></span><span>Claiming…</span></button>`;
  }
  if (status === 'claimed') {
    return `<button type="button" class="btn btn--violet" data-action="close-island">${ICON.checkCircle}<span>Done</span></button>`;
  }
  if (status === 'skipped') {
    return `<button type="button" class="btn btn--violet btn--wide" data-action="restore-game" data-game-id="${id}">${ICON.restore}<span>Restore to available</span></button>`;
  }
  if (status === 'action_required') {
    const resumeLabel = missingOrigins.length ? 'Allow access & resume' : 'Recheck & resume';
    return `
      <button type="button" class="btn btn--primary btn--wide" data-action="resume-claim" data-game-id="${id}" ${busy ? 'disabled aria-busy="true"' : ''}>
        ${busy ? '<span class="btn-spinner-ring" aria-hidden="true"></span><span>Resuming…</span>' : `${ICON.refresh}<span>${resumeLabel}</span>`}
      </button>
      <button type="button" class="btn btn--ghost" data-action="restore-game" data-game-id="${id}" ${busy ? 'disabled' : ''}>${ICON.restore}<span>Reset to available</span></button>
      <button type="button" class="btn btn--ghost" data-action="skip-game" data-game-id="${id}" ${busy ? 'disabled' : ''}>${ICON.skip}<span>Skip</span></button>`;
  }
  return `
    <button type="button" class="btn btn--primary btn--wide" data-action="claim-game" data-game-id="${id}" ${busy ? 'disabled aria-busy="true"' : ''}>
      ${busy ? '<span class="btn-spinner-ring" aria-hidden="true"></span><span>Starting…</span>' : `${ICON.play}<span>Claim</span>`}
    </button>
    <button type="button" class="btn btn--ghost" data-action="skip-game" data-game-id="${id}" ${busy ? 'disabled' : ''}>${ICON.skip}<span>Skip</span></button>`;
}

function gameIslandHtml(game) {
  const now = Date.now();
  const platform = PLATFORMS[game.platform] || { name: game.platform, shortName: game.platform };
  const status = GAME_STATUSES[game.status] ? game.status : 'available';
  const statusLabel = GAME_STATUSES[status].label;
  const remaining = Number(game.expiresAt) - now;
  const urgent = remaining > 0 && remaining <= URGENT_MS;
  const original = game.originalPriceFormatted || formatMoney(game.originalPrice || 0, game.currency || 'USD');
  const queue = getQueue();
  const queueIndex = queue.pending.findIndex((item) => item.gameId === game.id);
  // Demo samples never touch a storefront or ask for host permissions.
  const missingOrigins = game.demo ? [] : missingOriginsFor(game.platform);
  const busy = ui.claimPending === game.id;
  const storeUrl = safeExternalUrl(game.storeUrl || game.claimUrl || '');
  const storeLink = !game.demo && storeUrl
    ? `<a class="link-btn" href="${esc(storeUrl)}" target="_blank" rel="noopener noreferrer" title="Open the storefront page in a new tab">${ICON.external}<span>Open store page</span></a>`
    : '';
  const description = game.description ? esc(game.description) : 'No description was provided by the store feed.';
  const seller = game.seller ? esc(game.seller) : esc(platform.name);
  const chipText = status === 'claimed' ? 'In your library' : status === 'available' ? 'Limited-time giveaway' : 'Temporary giveaway';

  return `
    <div class="island-game">
      <div class="island-hero">
        <img src="${esc(assetUrl(game.cover))}" alt="" draggable="false" data-fallback="no" />
        <div class="island-hero-top">
          <span class="platform-badge" style="${logoStyle(game.platform)}"><span class="logo-mask" aria-hidden="true"></span>${esc(platform.shortName || platform.name)}</span>
          ${game.demo ? '<span class="hero-value-chip">Demo sample</span>' : ''}
        </div>
        <div class="island-hero-bottom">
          <span class="hero-value-chip">${ICON.sparkles}<span>${esc(chipText)}</span></span>
        </div>
      </div>
      <div class="island-body">
        <h1 id="islandHeading" class="island-title">${esc(game.title)}</h1>
        <p class="island-desc">${description}</p>
        <div class="price-panel" aria-label="Original price ${esc(original)}, today free">
          <div class="price-col">
            <span class="price-label">Original price</span>
            <span class="price-was">${esc(original)}</span>
          </div>
          <span class="price-arrow" aria-hidden="true"></span>
          <div class="price-col price-col--free">
            <span class="price-label">Today</span>
            <span class="price-now">FREE</span>
          </div>
          <span class="price-save">Save 100%</span>
        </div>
        <div class="game-facts">
          <div class="game-fact">
            <span class="game-fact-label">${ICON.clock} Offer ends</span>
            <span class="game-fact-value ${urgent ? 'is-urgent' : ''}" data-expiry-full title="${esc(formatExpiryFull(game.expiresAt))}">${esc(formatExpiryFull(game.expiresAt))}</span>
          </div>
          <div class="game-fact">
            <span class="game-fact-label">${ICON.shieldCheck} Status</span>
            <span class="game-fact-value" data-status="${status}">${esc(statusLabel)}</span>
          </div>
          <div class="game-fact">
            <span class="game-fact-label">${ICON.store} Store</span>
            <span class="game-fact-value" title="${seller}">${seller}</span>
          </div>
        </div>
        ${gameCallout(game, { status, queueIndex, missingOrigins })}
        <div class="island-actions">${gameActions(game, { status, busy, missingOrigins })}</div>
        ${storeLink ? `<div class="island-footer-links">${storeLink}</div>` : ''}
        <p class="island-safety">${ICON.shieldCheck}<span>GiftDrop only confirms orders when the storefront shows a $0.00 total. It never enters passwords, 2FA codes, or solves CAPTCHAs.</span></p>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Dynamic Island — More Settings & Permissions
// ---------------------------------------------------------------------------

function settingsIslandHtml() {
  const settings = getSettings();
  const scanner = getScanner();
  const pendingKey = ui.settingPending;
  const anyMissing = missingPlatformsCount() > 0;

  const originRows = PLATFORM_ORDER.map((id) => {
    const meta = PLATFORMS[id];
    const optional = getOptionalOrigins(id);
    const missing = missingOriginsFor(id);
    let stateLabel = 'Included';
    let stateClass = 'origin-state origin-state--included';
    let action = '';
    let hostText = hostsFromOrigins(meta.requiredOrigins || []);
    if (optional.length) {
      hostText = hostsFromOrigins(optional);
      if (missing.length) {
        stateLabel = 'Needs access';
        stateClass = 'origin-state origin-state--missing';
        action = `<button type="button" class="mini-btn" data-action="request-platform-access" data-platform="${id}" aria-label="Allow GiftDrop site access for ${esc(meta.name)}">${ICON.lock}<span>Allow</span></button>`;
      } else {
        stateLabel = 'Allowed';
        stateClass = 'origin-state';
      }
    }
    if (!hostText) hostText = hostsFromOrigins(meta.optionalOrigins || []);
    return `
      <div class="origin-row">
        <span class="origin-icon" style="--p-color: ${esc(meta.brandColor)}; --p-rgb: ${esc(meta.brandRgb)}; ${logoStyle(id)}" aria-hidden="true"><span class="logo-mask"></span></span>
        <div class="origin-meta">
          <span class="origin-name">${esc(meta.name)}</span>
          <span class="origin-hosts" title="${esc(hostText)}">${esc(hostText || 'No extra site access needed')}</span>
        </div>
        <span class="${stateClass}">${esc(stateLabel)}</span>
        ${action}
      </div>`;
  }).join('');

  const prefRow = (key, label, desc, checked, { tag = '', disabled = false, extra = '' } = {}) => `
    <div class="pref-row">
      <div class="pref-text">
        <div class="pref-label"><span>${esc(label)}</span>${tag ? `<span class="pref-tag">${esc(tag)}</span>` : ''}</div>
        <span class="pref-desc">${esc(desc)}${extra ? ` ${esc(extra)}` : ''}</span>
      </div>
      <button type="button" class="toggle" role="switch" aria-checked="${checked ? 'true' : 'false'}"
        data-action="toggle-setting" data-setting="${key}" aria-label="Toggle ${esc(label)}"
        ${disabled || pendingKey === key ? 'disabled' : ''}>
        <span class="toggle-thumb"></span>
      </button>
    </div>`;

  return `
    <div class="island-head">
      <p class="eyebrow"><span class="eyebrow-star" aria-hidden="true">✦</span> Control room</p>
      <h2 id="islandHeading">More Settings &amp; Permissions</h2>
      <p class="island-lede">Site access is optional and only used to click through a claim on that storefront. Scanning uses public data feeds and never needs these permissions.</p>
    </div>
    <div class="settings-body">
      <section class="settings-section" aria-label="Storefront site access">
        <div class="section-head">
          <div>
            <h3>Storefront site access</h3>
            <p>Allow only the stores you want GiftDrop to help claim from. You can revoke access at any time in Chrome's extension settings.</p>
          </div>
          ${anyMissing ? `<button type="button" class="mini-btn" data-action="request-all-access">${ICON.lock}<span>Allow all</span></button>` : ''}
        </div>
        <div class="origin-list">${originRows}</div>
      </section>
      <section class="settings-section" aria-label="Behavior">
        <div class="section-head">
          <div>
            <h3>Behavior</h3>
            <p>Fine-tune notifications, catalog scope and the sample library.</p>
          </div>
        </div>
        <div class="pref-list">
          ${prefRow('notifications', 'Desktop notifications', 'Show a Chrome notification when a claim finishes. Blocked items always wait for you in the dashboard.', settings.notifications)}
          ${prefRow('includeDlc', 'Include DLC & add-ons', 'Also scan temporary 100% off DLC and add-ons. Leave off to see base games only.', settings.includeDlc)}
          ${prefRow('demoMode', 'Demo mode (sample library)', 'Preview nine original sample games with simulated claims. Demo cards never mix with live drops.', settings.demoMode, {
            tag: 'Demo',
            disabled: scanner.isScanning,
            extra: scanner.isScanning ? 'Locked while a scan is running.' : '',
          })}
        </div>
      </section>
      <section class="settings-section" aria-label="Privacy and safety">
        <div class="privacy-note">
          ${ICON.shieldCheck}
          <span>GiftDrop is serverless and local-first. Login dots come from Chrome's own cookie jar, and cookie values or credentials are never stored or sent anywhere. Claim steps only confirm an order when the page shows a $0.00 total.</span>
        </div>
      </section>
      <div class="island-actions island-actions--end">
        <button type="button" class="btn btn--ghost" data-action="close-island">Done</button>
      </div>
    </div>`;
}

function refreshIsland() {
  if (!island || !island.isOpen()) return;
  const kind = island.getKind();
  if (kind === 'game') {
    const game = findGame(ui.openGameId);
    if (!game || !isVisibleGame(game, Date.now())) {
      ui.openGameId = null;
      const title = game?.title;
      island.close('unavailable');
      if (title) {
        window.setTimeout(() => toast(`${title} is no longer in orbit.`, { tone: 'info' }), 60);
      }
      return;
    }
    island.setContent(gameIslandHtml(game), { labelledBy: 'islandHeading', className: '' });
  } else if (kind === 'settings') {
    island.setContent(settingsIslandHtml(), { labelledBy: 'islandHeading', className: 'island--settings' });
  }
}

function openGameIsland(game) {
  if (!game || !isVisibleGame(game)) return;
  ui.openGameId = game.id;
  island.open({ kind: 'game', html: gameIslandHtml(game), className: '', labelledBy: 'islandHeading' });
}

function openSettingsIsland() {
  ui.openGameId = null;
  island.open({ kind: 'settings', html: settingsIslandHtml(), className: 'island--settings', labelledBy: 'islandHeading' });
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

async function refreshPermissions() {
  const resp = await send('GET_PERMISSIONS');
  if (resp && resp.ok && resp.permissions) {
    state.permissions = resp.permissions;
    renderAll();
  }
}

/**
 * Ask Chrome for optional host permissions. Must be invoked synchronously from
 * a click handler (no awaits before chrome.permissions.request is called).
 */
async function requestOriginsNow(origins) {
  const list = Array.from(new Set((Array.isArray(origins) ? origins : []).filter(Boolean)));
  if (!list.length) return true;
  if (!chrome?.permissions?.request) {
    toast('Chrome permissions are not available in this window.', { tone: 'error' });
    return false;
  }
  try {
    return await chrome.permissions.request({ origins: list });
  } catch (error) {
    const raw = String(error && error.message ? error.message : error || '');
    const gesture = /user gesture/i.test(raw);
    toast(
      gesture
        ? 'Chrome needs a fresh click to ask for site access. Please click Allow again.'
        : 'Chrome could not open the permission prompt. Try again from More Settings & Permissions.',
      { tone: 'warning', duration: 5600 },
    );
    return false;
  }
}

async function handlePermissionAction(platformId) {
  if (!PLATFORMS[platformId]) return;
  const missing = missingOriginsFor(platformId);
  if (!missing.length) {
    await refreshPermissions();
    toast(`Site access is already allowed for ${PLATFORMS[platformId].name}.`, { tone: 'info' });
    return;
  }
  const granted = await requestOriginsNow(missing);
  if (granted) {
    await refreshPermissions();
    toast(`Site access allowed for ${PLATFORMS[platformId].name}. Claims can run there now.`, { tone: 'success', duration: 4600 });
  } else {
    toast(`Site access was not granted for ${PLATFORMS[platformId].name}. You can allow it later in More Settings.`, { tone: 'warning', duration: 5200 });
  }
}

async function handleAllowAllPermissions() {
  const origins = [];
  for (const id of PLATFORM_ORDER) origins.push(...missingOriginsFor(id));
  if (!origins.length) {
    await refreshPermissions();
    toast('Every storefront already has site access.', { tone: 'info' });
    return;
  }
  const granted = await requestOriginsNow(origins);
  if (granted) {
    await refreshPermissions();
    toast('Storefront site access granted. GiftDrop can run claim steps now.', { tone: 'success', duration: 4600 });
  } else {
    toast('Site access was not granted. You can allow stores one at a time whenever you need them.', { tone: 'warning', duration: 5200 });
  }
}

// ---------------------------------------------------------------------------
// Actions — scan, platforms, settings
// ---------------------------------------------------------------------------

async function handleScanNow() {
  if (ui.scanRequest) return;
  ui.scanRequest = true;
  renderHeader();
  renderLibrary();
  renderScannerPanel();

  const resp = await send('SCAN_NOW');
  ui.scanRequest = false;

  if (!resp.ok) {
    if (resp.error === 'scan_in_progress' || resp.code === 'scan_in_progress' || resp.status === 'scanning') {
      toast('A scan is already running. Give it a moment to finish.', { tone: 'info' });
    } else {
      toast(resp.message || 'The scan could not start.', { tone: 'error', duration: 5600 });
    }
  } else if (resp.status === 'success') {
    const count = visibleGames().length;
    toast(
      resp.mode === 'demo'
        ? `Demo library refreshed — ${count} sample ${count === 1 ? 'drop' : 'drops'} in orbit.`
        : `Scan complete — ${count} ${count === 1 ? 'drop' : 'drops'} in orbit.`,
      { tone: 'success', duration: 4400 },
    );
  } else if (resp.status === 'partial') {
    toast('Scan finished — some feeds were unavailable. Cached cards were kept.', { tone: 'warning', duration: 5400 });
  } else {
    toast('The scan could not reach the feeds. Cached cards were kept.', { tone: 'error', duration: 5600 });
  }

  renderHeader();
  renderLibrary();
  renderScannerPanel();
}

async function handleTogglePlatform(platformId) {
  if (!PLATFORMS[platformId] || ui.platformPending) return;
  const platforms = getPlatforms();
  const next = !platforms[platformId]?.enabled;
  const meta = PLATFORMS[platformId];
  ui.platformPending = platformId;
  renderPlatformsPanel();

  const resp = await send('UPDATE_PLATFORMS', { [platformId]: { enabled: next } });
  ui.platformPending = null;

  if (!resp.ok) {
    renderPlatformsPanel();
    toast(resp.message || `Could not update ${meta.name}.`, { tone: 'error' });
    return;
  }
  renderPlatformsPanel();

  if (next) {
    if (resp.scanTriggered) toast(`${meta.name} is on — scanning for new drops now.`, { tone: 'info', duration: 4200 });
    else if (Array.isArray(resp.newlyEnabled) && resp.newlyEnabled.length) toast(`${meta.name} is on. Scanning next.`, { tone: 'info' });
  } else {
    toast(`${meta.name} is off — hidden from the library, with its queued auto-claims stopped.`, { tone: 'info', duration: 4400 });
  }
}

async function handleToggleSetting(key, actionEl) {
  if (!TOGGLE_SETTINGS.has(key)) return;
  if (ui.settingPending) return;
  if (key === 'demoMode' && getScanner().isScanning) {
    toast('Wait for the current scan to finish before switching between demo and live libraries.', { tone: 'warning', duration: 4800 });
    return;
  }
  const settings = getSettings();
  const value = !Boolean(settings[key]);
  ui.settingPending = key;
  if (actionEl instanceof HTMLButtonElement) actionEl.disabled = true;

  const resp = await send('UPDATE_SETTINGS', { [key]: value });
  ui.settingPending = null;
  renderScannerPanel();
  refreshIsland();

  if (!resp.ok) {
    const button = actionEl instanceof HTMLButtonElement && actionEl.isConnected ? actionEl : null;
    if (button) button.disabled = false;
    if (key === 'demoMode' && resp.error === 'scan_in_progress') refreshIsland();
    toast(resp.message || 'Could not update that setting.', { tone: resp.error === 'scan_in_progress' ? 'warning' : 'error', duration: 5000 });
    return;
  }

  if (key === 'demoMode') {
    toast(
      value
        ? 'Demo mode is on — showing the original sample library only. Claims are simulated.'
        : 'Live mode restored — only real storefront drops are shown.',
      { tone: 'info', duration: 4800 },
    );
  } else if (key === 'autoClaim') {
    toast(
      value
        ? 'Auto-Claim is armed. Available drops run one at a time in the background.'
        : 'Auto-Claim is off. Pending automatic work was cleared.',
      { tone: 'info', duration: 4600 },
    );
  } else if (key === 'autoScan') {
    toast(value ? `Auto-Scan is on — every ${settings.scanIntervalHours}h.` : 'Auto-Scan is off. You can still scan manually.', { tone: 'info' });
  } else if (key === 'includeDlc') {
    toast(value ? 'DLC & add-ons will be included in the next scan.' : 'DLC & add-ons are excluded from scans.', { tone: 'info' });
  } else if (key === 'notifications') {
    toast(value ? 'Desktop notifications are on.' : 'Desktop notifications are off.', { tone: 'info' });
  }
}

async function handleSetInterval(hours) {
  if (!SCAN_INTERVALS.includes(hours)) return;
  const settings = getSettings();
  if (settings.scanIntervalHours === hours) return;
  const resp = await send('UPDATE_SETTINGS', { scanIntervalHours: hours });
  if (!resp.ok) {
    toast(resp.message || 'Could not change the scan interval.', { tone: 'error' });
    return;
  }
  if (settings.autoScan) {
    toast(`Auto-Scan interval set to every ${hours} hour${hours > 1 ? 's' : ''}.`, { tone: 'info' });
  }
}

async function handleSetRunMode(mode) {
  if (mode !== 'browser_startup' && mode !== 'on_open') return;
  const settings = getSettings();
  if (settings.runMode === mode) return;
  const resp = await send('UPDATE_SETTINGS', { runMode: mode });
  if (!resp.ok) {
    toast(resp.message || 'Could not change Run Mode.', { tone: 'error' });
    return;
  }
  toast(
    mode === 'browser_startup'
      ? 'Run Mode set to browser startup. Auto-Scan checks feeds whenever Chrome starts.'
      : 'Run Mode set to dashboard open. Auto-Scan checks feeds whenever you open GiftDrop.',
    { tone: 'info', duration: 4400 },
  );
}

// ---------------------------------------------------------------------------
// Actions — profile
// ---------------------------------------------------------------------------

async function saveProfile() {
  if (ui.profileSaving) return;
  const input = document.getElementById('profileNameInput');
  if (!(input instanceof HTMLInputElement)) return;
  const name = cleanDisplayName(input.value);
  if (!name) {
    toast('Display name cannot be empty.', { tone: 'warning' });
    input.focus();
    return;
  }
  const current = getProfile();
  if (name === current.displayName) {
    ui.profileEditing = false;
    renderProfilePanel();
    return;
  }

  ui.profileSaving = true;
  const form = document.getElementById('profileForm');
  if (form) {
    for (const button of form.querySelectorAll('button')) button.disabled = true;
  }
  const resp = await send('UPDATE_PROFILE', { displayName: name });
  ui.profileSaving = false;

  if (!resp.ok) {
    if (form) {
      for (const button of form.querySelectorAll('button')) button.disabled = false;
    }
    toast(resp.message || 'Could not update your display name.', { tone: 'error' });
    return;
  }
  ui.profileEditing = false;
  state.userProfile = { ...getProfile(), displayName: name, source: 'custom', updatedAt: Date.now() };
  renderProfilePanel();
  toast('Display name updated.', { tone: 'success' });
}

async function resetProfileToChrome() {
  if (ui.profileSaving) return;
  ui.profileSaving = true;
  const resp = await send('UPDATE_PROFILE', { resetToChrome: true });
  ui.profileSaving = false;
  if (!resp.ok) {
    toast(resp.message || 'Could not reset the profile.', { tone: 'error' });
    return;
  }
  ui.profileEditing = false;
  const snapshot = await send('GET_STATE');
  if (snapshot && snapshot.ok) applyStateResponse(snapshot);
  renderAll();
  toast(
    resp.source === 'chrome' ? 'Using your Chrome profile again.' : 'Reset to the local guest profile.',
    { tone: 'info' },
  );
}

// ---------------------------------------------------------------------------
// Actions — claims, skip, restore
// ---------------------------------------------------------------------------

async function handleClaimAction(action, gameId) {
  const game = findGame(gameId);
  if (!game) {
    toast('That game is no longer in your library.', { tone: 'warning' });
    refreshIsland();
    return;
  }
  const isResume = action === 'resume-claim';
  const title = game.title;
  let origins = [];
  if (!game.demo) {
    const link = game.claimUrl || game.storeUrl || '';
    // External giveaway pages never run our engine, so don't ask for storefront
    // access up front — the background will mark them as external_page.
    if (isAllowedClaimUrl(game.platform, link)) origins = missingOriginsFor(game.platform);
  }

  ui.claimPending = gameId;
  refreshIsland();

  if (origins.length) {
    const granted = await requestOriginsNow(origins);
    if (!granted) {
      ui.claimPending = null;
      refreshIsland();
      toast('Site access was not granted, so the claim did not start. Allow it in More Settings & Permissions, or try again.', { tone: 'warning', duration: 5600 });
      return;
    }
    await refreshPermissions();
  }

  let resp = await send(isResume ? 'RESUME_CLAIM' : 'CLAIM_GAME', { gameId });
  if (!resp.ok && resp.error === 'permission_required' && Array.isArray(resp.origins) && resp.origins.length) {
    const granted = await requestOriginsNow(resp.origins);
    if (granted) {
      await refreshPermissions();
      ui.claimPending = gameId;
      resp = await send(isResume ? 'RESUME_CLAIM' : 'CLAIM_GAME', { gameId });
    }
  }
  ui.claimPending = null;

  if (!resp.ok) {
    toast(resp.message || 'The claim could not start.', {
      tone: resp.error === 'claim_in_progress' || resp.error === 'platform_disabled' ? 'warning' : 'error',
      duration: 5200,
    });
    refreshIsland();
    return;
  }

  if (resp.alreadyRunning) {
    refreshIsland();
    return;
  }
  if (game.demo) {
    toast(`Simulating a claim for ${title} in demo mode…`, { tone: 'info', duration: 3600 });
  } else if (resp.resumed) {
    toast(`Rechecking ${title} in the storefront tab…`, { tone: 'info', duration: 4200 });
  } else {
    toast(`Claiming ${title} — follow along in the storefront tab.`, { tone: 'info', duration: 4400 });
  }
  refreshIsland();
  window.setTimeout(() => refreshIsland(), 140);
}

async function handleGameSkipOrRestore(action, gameId) {
  const game = findGame(gameId);
  if (!game) {
    toast('That game is no longer in your library.', { tone: 'warning' });
    refreshIsland();
    return;
  }
  const title = game.title;
  const resp = await send(action === 'skip-game' ? 'SKIP_GAME' : 'RESTORE_GAME', { gameId });
  if (!resp.ok) {
    toast(resp.message || 'Could not update that game.', {
      tone: resp.error === 'claim_in_progress' ? 'warning' : 'error',
      duration: 4800,
    });
    return;
  }
  toast(
    action === 'skip-game'
      ? `${title} skipped. Restore it from the card any time before it expires.`
      : `${title} is available again.`,
    { tone: action === 'skip-game' ? 'info' : 'success', duration: 3800 },
  );
  refreshIsland();
  window.setTimeout(() => refreshIsland(), 120);
}

// ---------------------------------------------------------------------------
// State loading & synchronisation
// ---------------------------------------------------------------------------

function applyStateResponse(resp) {
  if (!resp || !resp.ok) return;
  if (resp.userProfile) state.userProfile = sanitizeProfile(resp.userProfile);
  if (resp.settings) state.settings = sanitizeSettings(resp.settings);
  if (resp.platforms) state.platforms = sanitizePlatforms(resp.platforms);
  if (Array.isArray(resp.games)) state.games = resp.games;
  if (Array.isArray(resp.history)) state.history = resp.history;
  if (resp.scannerState) state.scannerState = sanitizeScannerState(resp.scannerState);
  if (resp.claimQueue) state.claimQueue = sanitizeClaimQueue(resp.claimQueue);
  if (resp.auth && typeof resp.auth === 'object') {
    state.auth = resp.auth;
    state.authLoaded = true;
  }
  if (resp.permissions && typeof resp.permissions === 'object') state.permissions = resp.permissions;
}

function renderLoadingState(message, sub = '') {
  els.gameGrid.hidden = true;
  els.emptyState.hidden = false;
  els.emptyState.className = 'empty-state';
  els.emptyState.innerHTML = `<div class="empty-visual" aria-hidden="true"><div class="empty-glow"></div><div class="empty-ring"></div><div class="empty-planet"></div><div class="empty-moon"></div></div><h3>${esc(message)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}`;
}

function renderAll({ profile = true } = {}) {
  renderHeader();
  renderLibrary();
  if (profile && !ui.profileEditing) renderProfilePanel();
  renderPlatformsPanel();
  renderScannerPanel();
  refreshIsland();
}

async function loadState() {
  if (!state.loaded) {
    els.headerStatus.className = 'header-status header-status--scanning';
    els.headerStatus.innerHTML = '<span class="status-orb status-orb--scanning"></span><span class="header-status-text">Waking up GiftDrop…</span>';
  }
  const resp = await send('GET_STATE');
  if (!resp.ok) {
    ui.loadError = resp.message || 'Could not load your library.';
    els.app.setAttribute('aria-busy', 'false');
    els.headerStatus.className = 'header-status header-status--error';
    els.headerStatus.innerHTML = `<span class="status-orb status-orb--error"></span><span class="header-status-text">Could not load your library</span>`;
    renderLoadingState('GiftDrop could not reach its background worker.', ui.loadError);
    toast(ui.loadError, { tone: 'error', duration: 6500 });
    return false;
  }
  delete ui.loadError;
  applyStateResponse(resp);
  state.loaded = true;
  state.authLoaded = true;
  els.app.setAttribute('aria-busy', 'false');
  renderAll();
  lastAuthAt = Date.now();

  // Let the service worker know the dashboard is open (Run Mode: on_open).
  send('DASHBOARD_OPENED').then((opened) => {
    if (opened && opened.ok && opened.willScan) {
      // The scanner flips isScanning in storage and broadcasts scan_started;
      // re-render the header right away for a snappy hand-off.
      window.setTimeout(() => {
        if (isScanningVisual()) {
          renderHeader();
          renderLibrary();
          renderScannerPanel();
        }
      }, 220);
    }
  }).catch(() => {});
  return true;
}

function handleStorageChanges(changes, areaName) {
  if (areaName && areaName !== 'local') return;
  let touched = false;
  let gamesOrQueue = false;
  if (Object.prototype.hasOwnProperty.call(changes, 'userProfile')) {
    state.userProfile = sanitizeProfile(changes.userProfile.newValue);
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'settings')) {
    state.settings = sanitizeSettings(changes.settings.newValue);
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'platforms')) {
    state.platforms = sanitizePlatforms(changes.platforms.newValue);
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'games')) {
    state.games = Array.isArray(changes.games.newValue) ? changes.games.newValue : [];
    touched = true;
    gamesOrQueue = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'history')) {
    state.history = Array.isArray(changes.history.newValue) ? changes.history.newValue : [];
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'scannerState')) {
    state.scannerState = sanitizeScannerState(changes.scannerState.newValue);
    touched = true;
  }
  if (Object.prototype.hasOwnProperty.call(changes, 'claimQueue')) {
    state.claimQueue = sanitizeClaimQueue(changes.claimQueue.newValue);
    touched = true;
    gamesOrQueue = true;
  }
  if (!touched) return;

  // While the user is editing their profile form, don't yank the input out
  // from under them because an unrelated storage key changed.
  renderAll({ profile: !ui.profileEditing });

  if (gamesOrQueue) {
    const scanner = getScanner();
    if (scanner.isScanning && !ui.scanRequest) {
      // A background scan started; make sure the scan UI is visible promptly.
      els.scanBeam.hidden = false;
    }
  }
}

async function refreshAuth(force = false) {
  if (authRefreshing) return;
  const now = Date.now();
  if (!force && now - lastAuthAt < 12000) return;
  authRefreshing = true;
  lastAuthAt = now;
  const ids = PLATFORM_ORDER.filter((id) => getPlatforms()[id]?.enabled);
  const resp = await send('CHECK_AUTH', { platforms: ids.length ? ids : PLATFORM_ORDER });
  authRefreshing = false;
  if (resp && resp.ok && resp.auth) {
    state.auth = { ...state.auth, ...resp.auth };
    state.authLoaded = true;
    renderPlatformsPanel();
  }
}

// ---------------------------------------------------------------------------
// Background broadcasts (toasts for lifecycle events that aren't a reply)
// ---------------------------------------------------------------------------

const AUTO_SCAN_TRIGGERS = new Set(['alarm', 'startup', 'browser_startup', 'on_open']);

function handleBroadcast(message) {
  if (!message || message.type !== 'GD_BROADCAST') return;
  const event = message.event;
  const payload = message.payload || {};

  switch (event) {
    case 'claim_started': {
      if (payload.trigger === 'auto' && payload.title && !payload.resumed) {
        toast(
          payload.demo
            ? `Auto-Claim is simulating ${payload.title} in demo mode…`
            : `Auto-Claim started for ${payload.title}.`,
          { tone: 'info', duration: 3600 },
        );
      }
      break;
    }
    case 'claim_success': {
      const title = payload.title || 'Your game';
      if (payload.demo) {
        toast(`${title} claimed in demo mode — simulated, no real store changed.`, { tone: 'success', duration: 4800 });
      } else if (payload.trigger === 'auto') {
        toast(`Auto-Claimed ${title}! It's now in your ${platformName(payload.platform)} library.`, { tone: 'success', duration: 5600 });
      } else {
        toast(`${title} is in your ${platformName(payload.platform)} library.`, { tone: 'success', duration: 5200 });
      }
      // Success is a good moment to re-check sign-in dots.
      window.setTimeout(() => refreshAuth(true), 600);
      break;
    }
    case 'claim_action_required': {
      const meta = claimReasonMeta(payload.reason);
      const who = payload.title ? `${payload.title}: ` : '';
      toast(`${who}${meta.title}. ${payload.message || meta.detail}`, { tone: 'warning', duration: 6800 });
      break;
    }
    case 'claim_failed': {
      toast(payload.message || 'The claim could not start.', {
        tone: payload.reason === 'permission_required' ? 'warning' : 'error',
        duration: 6200,
      });
      break;
    }
    case 'claim_tab_closed': {
      toast(`${payload.title || 'That game'} is available again — its claim tab was closed before the claim finished.`, {
        tone: 'warning',
        duration: 5600,
      });
      break;
    }
    case 'claim_resumed': {
      if (payload.auto) {
        toast(`Blocker cleared — Auto-Claim resumed ${payload.title || 'the next drop'}.`, { tone: 'info', duration: 4400 });
      } else if (payload.source === 'fallback_cleared') {
        const game = findGame(payload.gameId);
        toast(`Page cleared — resuming ${game?.title || 'your claim'}.`, { tone: 'info', duration: 4400 });
      }
      break;
    }
    case 'scan_finished': {
      if (AUTO_SCAN_TRIGGERS.has(payload.trigger)) {
        const count = visibleGames().length;
        if (payload.status === 'success') {
          toast(
            payload.mode === 'demo'
              ? `Scheduled demo refresh finished — ${count} sample ${count === 1 ? 'drop' : 'drops'} in orbit.`
              : `Scheduled scan finished — ${count} ${count === 1 ? 'drop' : 'drops'} in orbit.`,
            { tone: 'success', duration: 4200 },
          );
        } else if (payload.status === 'partial') {
          toast('Scheduled scan finished — some feeds were unavailable. Cached cards were kept.', { tone: 'warning', duration: 5400 });
        } else {
          toast('Scheduled scan could not reach the feeds. Cached cards were kept.', { tone: 'error', duration: 5400 });
        }
      }
      window.setTimeout(() => refreshAuth(true), 500);
      window.setTimeout(() => refreshPermissions(), 200);
      break;
    }
    case 'mode_switched': {
      // Storage listeners already swapped the library; make sure demo/live
      // transitions repaint from a clean slate.
      renderAll({ profile: false });
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Click / submit / keyboard delegation
// ---------------------------------------------------------------------------

function novaCoordinates(event, target) {
  let x = Number(event.clientX) || 0;
  let y = Number(event.clientY) || 0;
  if ((x <= 0 || y <= 0) && target instanceof Element) {
    const rect = target.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }
  }
  return { x, y };
}

function onDocumentClick(event) {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest('[data-action]');
  if (!target) return;
  if (target.matches(':disabled, [aria-disabled="true"]')) return;
  const action = target.dataset.action;

  switch (action) {
    case 'open-game': {
      const card = target.closest('.game-card');
      const game = findGame(card?.dataset.gameId);
      if (game) openGameIsland(game);
      break;
    }
    case 'close-island':
      island.close('action');
      break;
    case 'open-settings':
      openSettingsIsland();
      break;
    case 'scan-now':
      handleScanNow();
      break;
    case 'retry-load':
      loadState();
      break;
    case 'toggle-platform':
      handleTogglePlatform(target.dataset.platform);
      break;
    case 'toggle-setting':
      handleToggleSetting(target.dataset.setting, target);
      break;
    case 'set-interval': {
      const hours = Number(target.dataset.hours);
      if (Number.isFinite(hours)) handleSetInterval(hours);
      break;
    }
    case 'set-runmode':
      handleSetRunMode(target.dataset.mode);
      break;
    case 'edit-profile':
      ui.profileEditing = true;
      renderProfilePanel();
      requestAnimationFrame(() => {
        const input = document.getElementById('profileNameInput');
        if (input instanceof HTMLInputElement) {
          input.focus();
          input.select();
        }
      });
      break;
    case 'cancel-profile':
      ui.profileEditing = false;
      renderProfilePanel();
      break;
    case 'reset-profile':
      resetProfileToChrome();
      break;
    case 'claim-game': {
      const { x, y } = novaCoordinates(event, target);
      supernovaBurst(x, y, { intensity: 1 });
      handleClaimAction('claim-game', target.dataset.gameId);
      break;
    }
    case 'resume-claim':
      handleClaimAction('resume-claim', target.dataset.gameId);
      break;
    case 'skip-game':
      handleGameSkipOrRestore('skip-game', target.dataset.gameId);
      break;
    case 'restore-game':
      handleGameSkipOrRestore('restore-game', target.dataset.gameId);
      break;
    case 'request-platform-access':
      handlePermissionAction(target.dataset.platform);
      break;
    case 'request-all-access':
      handleAllowAllPermissions();
      break;
    case 'dismiss-toast':
      dismissToast(target);
      break;
    default:
      break;
  }
}

function onDocumentSubmit(event) {
  if (event.target instanceof HTMLFormElement && event.target.id === 'profileForm') {
    event.preventDefault();
    saveProfile();
  }
}

function onDocumentKeydown(event) {
  const target = event.target;
  // Keyboard activation for game cards (Enter / Space open details).
  if (target instanceof Element && !(target instanceof HTMLButtonElement)) {
    const card = target.closest('.game-card');
    if (card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const game = findGame(card.dataset.gameId);
      if (game) openGameIsland(game);
      return;
    }
  }
  // Esc while editing the profile name cancels the inline form.
  if (event.key === 'Escape' && ui.profileEditing && !island?.isOpen()) {
    event.preventDefault();
    ui.profileEditing = false;
    renderProfilePanel();
    requestAnimationFrame(() => {
      els.profilePanel.querySelector('[data-action="edit-profile"]')?.focus();
    });
  }
}

function onImageError(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.fallback === 'no') {
    img.dataset.fallback = 'yes';
    img.src = assetUrl(FALLBACK_COVER_ASSET);
  }
}

function onVisibilityChange() {
  if (document.visibilityState !== 'visible' || !state.loaded) return;
  // Chrome suspends service workers freely; a gentle foreground resync keeps
  // the dashboard honest even if a storage event was missed while hidden.
  if (Date.now() - lastAuthAt > 60000) {
    refreshAuth(true);
    refreshPermissions();
  }
}

function bindEvents() {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('submit', onDocumentSubmit);
  document.addEventListener('keydown', onDocumentKeydown);
  document.addEventListener('error', onImageError, true);
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener(handleStorageChanges);
  }
  if (chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || message.type !== 'GD_BROADCAST') return false;
      handleBroadcast(message);
      return false;
    });
  }
  // Keep header/sidebar timestamps honest if the machine sleeps or wakes.
  window.addEventListener('focus', () => {
    if (!state.loaded) return;
    renderHeader();
    renderScannerPanel();
  });
}

// ---------------------------------------------------------------------------
// Timers
// ---------------------------------------------------------------------------

let slowTickId = 0;
let queueTickId = 0;

function startTimers() {
  if (slowTickId) window.clearInterval(slowTickId);
  if (queueTickId) window.clearInterval(queueTickId);

  // Every 30s: refresh relative timestamps, countdowns and auto-hide expired
  // cards. Countdowns still change at most once a minute, as specified.
  slowTickId = window.setInterval(() => {
    if (!state.loaded) return;
    renderHeader();
    renderLibrary();
    if (island?.isOpen() && island.getKind() === 'game') refreshIsland();
    const active = document.activeElement;
    const scannerBusy = active instanceof Node && els.scannerPanel.contains(active);
    if (!scannerBusy) renderScannerPanel();
    if (state.settings && ui.lastDemoMode !== getSettings().demoMode) {
      ui.lastDemoMode = getSettings().demoMode;
      refreshPermissions();
    }
  }, 30000);

  // Every second: live countdown on queued auto-claims.
  queueTickId = window.setInterval(() => {
    if (!state.loaded) return;
    const settings = getSettings();
    const queue = getQueue();
    if (!settings.autoClaim || queue.active || !queue.pending.length) return;
    const now = Date.now();
    const seconds = Math.max(1, Math.ceil(((Number(queue.nextRunAt) || now) - now) / 1000));
    const nextEl = els.scannerPanel.querySelector('[data-queue-next]');
    if (nextEl) nextEl.textContent = `Next in ~${seconds}s`;
    const hintEl = els.scannerPanel.querySelector('[data-auto-hint]');
    if (hintEl && hintEl.classList.contains('setting-hint--armed')) {
      hintEl.textContent = `Next claim in ~${seconds}s · ${queue.pending.length} queued`;
    }
  }, 1000);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  initEffects();
  island = createIsland({
    backdrop: els.islandBackdrop,
    island: els.island,
    appShell: els.app,
    onClose: () => {
      ui.openGameId = null;
    },
  });
  bindEvents();
  startTimers();
  els.app.setAttribute('aria-busy', 'true');
  loadState();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}



