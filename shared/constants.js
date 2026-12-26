/**
 * GiftDrop — shared constants for the dashboard, service worker and adapters.
 * Everything here is plain data / pure helpers so it can be imported from any
 * extension context (module service worker, dashboard pages, tests).
 */

export const EXTENSION_VERSION = '1.0.1';

export const PLATFORM_IDS = Object.freeze(['epic', 'steam', 'xbox', 'gog']);

export const PLATFORMS = Object.freeze({
  epic: {
    id: 'epic',
    name: 'Epic Games',
    shortName: 'Epic',
    tagline: 'Weekly free games',
    brandColor: '#c4b5fd',
    brandRgb: '196, 181, 253',
    logo: 'assets/logos/epic.svg',
    homeUrl: 'https://store.epicgames.com/en-US/free-games',
    loginUrl: 'https://www.epicgames.com/id/login',
    // Hosts where our injected claim engine is allowed to run.
    claimHosts: ['store.epicgames.com', 'www.epicgames.com'],
    requiredOrigins: [],
    optionalOrigins: ['https://store.epicgames.com/*', 'https://www.epicgames.com/*'],
  },
  steam: {
    id: 'steam',
    name: 'Steam',
    shortName: 'Steam',
    tagline: 'Free-to-keep packages',
    brandColor: '#7dd3fc',
    brandRgb: '125, 211, 252',
    logo: 'assets/logos/steam.svg',
    homeUrl: 'https://store.steampowered.com/',
    loginUrl: 'https://store.steampowered.com/login/',
    claimHosts: ['store.steampowered.com'],
    requiredOrigins: ['https://store.steampowered.com/*'],
    optionalOrigins: [],
  },
  xbox: {
    id: 'xbox',
    name: 'Xbox',
    shortName: 'Xbox',
    tagline: 'Microsoft Store drops',
    brandColor: '#86efac',
    brandRgb: '134, 239, 172',
    logo: 'assets/logos/xbox.svg',
    homeUrl: 'https://www.xbox.com/en-US/',
    loginUrl: 'https://www.xbox.com/en-US/',
    claimHosts: ['www.microsoft.com', 'www.xbox.com', 'apps.microsoft.com'],
    requiredOrigins: [],
    optionalOrigins: [
      'https://www.microsoft.com/*',
      'https://www.xbox.com/*',
      'https://apps.microsoft.com/*',
    ],
  },
  gog: {
    id: 'gog',
    name: 'GOG',
    shortName: 'GOG',
    tagline: 'DRM-free giveaways',
    brandColor: '#e9a6ff',
    brandRgb: '233, 166, 255',
    logo: 'assets/logos/gog.svg',
    homeUrl: 'https://www.gog.com/en/games?priceRange=free',
    loginUrl: 'https://www.gog.com/en/',
    claimHosts: ['www.gog.com'],
    requiredOrigins: [],
    optionalOrigins: ['https://www.gog.com/*'],
  },
});

export const SCAN_INTERVALS = Object.freeze([1, 3, 6, 12, 24]);

export const RUN_MODES = Object.freeze([
  { value: 'on_open', label: 'When dashboard opens', hint: 'Check feeds whenever you open GiftDrop.' },
  { value: 'browser_startup', label: 'At browser startup', hint: 'Check feeds as soon as Chrome starts.' },
]);

export const DEFAULT_SETTINGS = Object.freeze({
  autoScan: true,
  scanIntervalHours: 6,
  autoClaim: false,
  runMode: 'on_open',
  includeDlc: false,
  notifications: true,
  demoMode: false,
});

export const DEFAULT_PROFILE = Object.freeze({
  displayName: 'Guest Explorer',
  email: '',
  source: 'local', // 'chrome' | 'custom' | 'local'
  updatedAt: 0,
});

export const DEFAULT_PLATFORMS = Object.freeze({
  epic: Object.freeze({ enabled: true }),
  steam: Object.freeze({ enabled: true }),
  xbox: Object.freeze({ enabled: true }),
  gog: Object.freeze({ enabled: true }),
});

export const DEFAULT_SCANNER_STATE = Object.freeze({
  isScanning: false,
  scanStartedAt: 0,
  lastScanAt: 0,
  nextScanAt: 0,
  lastScanStatus: 'idle', // idle | success | partial | error
  lastScanSummary: null,
  errors: [],
  demoMode: false,
});

export const DEFAULT_CLAIM_QUEUE = Object.freeze({
  pending: [],
  active: null,
  nextRunAt: 0,
  lastRunAt: 0,
});

export const GAME_STATUSES = Object.freeze({
  available: { label: 'Available', short: 'Available' },
  claiming: { label: 'Claiming…', short: 'Claiming' },
  claimed: { label: 'Claimed', short: 'Claimed' },
  skipped: { label: 'Skipped', short: 'Skipped' },
  action_required: { label: 'Action needed', short: 'Action needed' },
});

export const CLAIM_REASONS = Object.freeze({
  login_required: {
    label: 'Sign in needed',
    title: 'Sign in to continue',
    detail: 'Sign in to your store account in the storefront tab. GiftDrop will pick up again once the login wall clears.',
  },
  two_factor_required: {
    label: '2FA needed',
    title: 'Two-factor verification',
    detail: 'Complete the two-factor step in the storefront tab. GiftDrop never asks for or stores your codes.',
  },
  captcha_required: {
    label: 'Security check',
    title: 'Complete the security check',
    detail: 'Finish the CAPTCHA / browser challenge in the storefront tab, then resume the claim.',
  },
  dom_mismatch: {
    label: 'Layout changed',
    title: 'Store page layout changed',
    detail: 'GiftDrop could not find the expected claim button. The storefront may have changed its layout, or the offer may have ended.',
  },
  paid_total: {
    label: 'Paid total stopped',
    title: 'Stopped to protect you',
    detail: 'GiftDrop detected a non-zero price or could not verify a $0.00 total, so it refused to place the order.',
  },
  external_page: {
    label: 'External page',
    title: 'This offer opened an external page',
    detail: 'The claim link left the storefront. Finish the claim manually in the open tab if it is safe, or resume after returning to the store page.',
  },
  permission_required: {
    label: 'Site access needed',
    title: 'Allow storefront access',
    detail: 'GiftDrop needs optional site access to run the claim step on this storefront. Allow it in More Settings & Permissions, then resume.',
  },
  age_gate: {
    label: 'Age check needed',
    title: 'Age verification required',
    detail: 'Confirm your age in the storefront tab, then resume the claim.',
  },
  unknown_error: {
    label: 'Needs attention',
    title: 'Claim needs another look',
    detail: 'Something interrupted the claim before it finished. Open the storefront tab, finish manually, or resume to try again.',
  },
});

export const ALARM_NAMES = Object.freeze({
  autoScan: 'giftdrop.autoScan',
  claimNudge: 'giftdrop.claimNudge',
});

export const CLAIM_TIMING = Object.freeze({
  // Real auto-claims wait 6–12 seconds between queue items (human-like pacing).
  realDelayMinMs: 6000,
  realDelayMaxMs: 12000,
  // Demo mode is only ever used with sample data and can run faster.
  demoDelayMinMs: 650,
  demoDelayMaxMs: 1050,
  demoClaimDurationMs: 1400,
  tabLoadTimeoutMs: 28000,
  flowWatchdogMs: 56000,
  fallbackWatchMs: 15 * 60 * 1000,
});

// Avoid hammering the dashboard / storefronts by rescans triggered by page opens.
export const OPEN_SCAN_THROTTLE_MS = 45 * 1000;

export const STORAGE_KEYS = Object.freeze([
  'userProfile',
  'settings',
  'platforms',
  'games',
  'history',
  'scannerState',
  'claimQueue',
]);

export function formatMoney(amount, currency = 'USD') {
  const value = Number(amount);
  if (!Number.isFinite(value)) return '';
  const code = String(currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

export function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function isPlatformId(value) {
  return PLATFORM_IDS.includes(value);
}

export function cleanDisplayName(value) {
  return String(value == null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function sanitizeSettings(input = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...(input && typeof input === 'object' ? input : {}) };
  const hours = SCAN_INTERVALS.includes(Number(merged.scanIntervalHours))
    ? Number(merged.scanIntervalHours)
    : DEFAULT_SETTINGS.scanIntervalHours;
  return {
    autoScan: Boolean(merged.autoScan),
    scanIntervalHours: hours,
    autoClaim: Boolean(merged.autoClaim),
    runMode: merged.runMode === 'browser_startup' ? 'browser_startup' : 'on_open',
    includeDlc: Boolean(merged.includeDlc),
    notifications: Boolean(merged.notifications),
    demoMode: Boolean(merged.demoMode),
  };
}

export function sanitizePlatforms(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const next = {};
  for (const id of PLATFORM_IDS) {
    next[id] = { enabled: source[id] ? source[id].enabled !== false : true };
  }
  return next;
}

export function sanitizeProfile(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const sourceType = ['chrome', 'custom', 'local'].includes(source.source) ? source.source : 'local';
  return {
    displayName: cleanDisplayName(source.displayName) || DEFAULT_PROFILE.displayName,
    email: typeof source.email === 'string' ? source.email.trim().slice(0, 180) : '',
    source: sourceType,
    updatedAt: Number.isFinite(Number(source.updatedAt)) ? Number(source.updatedAt) : 0,
  };
}

export function sanitizeScannerState(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const status = ['idle', 'success', 'partial', 'error'].includes(source.lastScanStatus)
    ? source.lastScanStatus
    : 'idle';
  return {
    isScanning: Boolean(source.isScanning),
    scanStartedAt: Number(source.scanStartedAt) || 0,
    lastScanAt: Number(source.lastScanAt) || 0,
    nextScanAt: Number(source.nextScanAt) || 0,
    lastScanStatus: status,
    lastScanSummary: source.lastScanSummary && typeof source.lastScanSummary === 'object'
      ? source.lastScanSummary
      : null,
    errors: Array.isArray(source.errors)
      ? source.errors
          .filter((e) => e && typeof e === 'object')
          .map((e) => ({
            platform: String(e.platform || 'scanner'),
            message: String(e.message || 'Feed unavailable'),
            at: Number(e.at) || 0,
          }))
      : [],
    demoMode: Boolean(source.demoMode),
  };
}

export function sanitizeClaimQueue(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const pending = Array.isArray(source.pending)
    ? source.pending
        .filter((p) => p && typeof p === 'object' && typeof p.gameId === 'string')
        .map((p) => ({
          gameId: p.gameId,
          platform: p.platform || 'epic',
          queuedAt: Number(p.queuedAt) || 0,
        }))
    : [];
  let active = null;
  if (source.active && typeof source.active === 'object' && typeof source.active.gameId === 'string') {
    active = {
      gameId: source.active.gameId,
      platform: source.active.platform || 'epic',
      tabId: Number.isInteger(source.active.tabId) ? source.active.tabId : null,
      trigger: source.active.trigger || 'auto',
      startedAt: Number(source.active.startedAt) || 0,
      timeoutAt: Number(source.active.timeoutAt) || 0,
      demo: Boolean(source.active.demo),
      injectedAt: Number(source.active.injectedAt) || 0,
      reengageCount: Number(source.active.reengageCount) || 0,
    };
  }
  return {
    pending,
    active,
    nextRunAt: Number(source.nextRunAt) || 0,
    lastRunAt: Number(source.lastRunAt) || 0,
  };
}

export function isAllowedClaimUrl(platform, url) {
  const config = PLATFORMS[platform];
  if (!config) return false;
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return config.claimHosts.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function getClaimOrigins(platform) {
  const config = PLATFORMS[platform];
  if (!config) return [];
  return [...new Set([...(config.requiredOrigins || []), ...(config.optionalOrigins || [])])];
}

export function getOptionalOrigins(platform) {
  return [...(PLATFORMS[platform]?.optionalOrigins || [])];
}

export function claimReasonMeta(reason) {
  return CLAIM_REASONS[reason] || CLAIM_REASONS.unknown_error;
}

export function normalizeText(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}