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