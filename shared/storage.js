/**
 * GiftDrop — chrome.storage.local helpers.
 *
 * Required schema keys:
 *   userProfile, settings, platforms, games, history, scannerState
 * Runtime queue key:
 *   claimQueue
 *
 * `transaction()` serialises read-modify-write cycles inside the service worker
 * so concurrent alarms/messages cannot clobber each other's updates.
 */

import {
  STORAGE_KEYS,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  DEFAULT_PLATFORMS,
  DEFAULT_SCANNER_STATE,
  DEFAULT_CLAIM_QUEUE,
  sanitizeSettings,
  sanitizePlatforms,
  sanitizeProfile,
  sanitizeScannerState,
  sanitizeClaimQueue,
} from './constants.js';

export { STORAGE_KEYS };

export function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

// A small promise-chain mutex. All writes that need read-modify-write go
// through transaction(); simple whole-key writes can use setLocal().
let mutex = Promise.resolve();

export function runExclusive(task) {
  const run = mutex.then(task, task);
  mutex = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function getRaw(keys = null) {
  return keys == null ? chrome.storage.local.get(null) : chrome.storage.local.get(keys);
}

export async function setLocal(patch) {
  if (!patch || !Object.keys(patch).length) return;
  await chrome.storage.local.set(patch);
}

export async function transaction(mutator) {
  return runExclusive(async () => {
    const data = await chrome.storage.local.get(null);
    const patch = await mutator(data);
    if (patch && typeof patch === 'object' && Object.keys(patch).length) {
      await chrome.storage.local.set(patch);
    }
    return patch || {};
  });
}

/**
 * Fill in missing schema keys on first install / upgrade. Existing values are
 * left untouched so we never clobber a user's library during bootstrap.
 */
export async function initializeStorage() {
  return transaction(async (data) => {
    const patch = {};
    if (!data.userProfile || typeof data.userProfile !== 'object') {
      patch.userProfile = clone(DEFAULT_PROFILE);
    }
    if (!data.settings || typeof data.settings !== 'object') {
      patch.settings = clone(DEFAULT_SETTINGS);
    }
    if (!data.platforms || typeof data.platforms !== 'object') {
      patch.platforms = clone(DEFAULT_PLATFORMS);
    }
    if (!Array.isArray(data.games)) patch.games = [];
    if (!Array.isArray(data.history)) patch.history = [];
    if (!data.scannerState || typeof data.scannerState !== 'object') {
      patch.scannerState = clone(DEFAULT_SCANNER_STATE);
    }
    if (!data.claimQueue || typeof data.claimQueue !== 'object') {
      patch.claimQueue = clone(DEFAULT_CLAIM_QUEUE);
    }
    return patch;
  });
}

export async function getProfile() {
  const raw = await chrome.storage.local.get('userProfile');
  return sanitizeProfile(raw.userProfile);
}

export async function getSettings() {
  const raw = await chrome.storage.local.get('settings');
  return sanitizeSettings(raw.settings);
}

export async function getPlatforms() {
  const raw = await chrome.storage.local.get('platforms');
  return sanitizePlatforms(raw.platforms);
}

export async function getGames() {
  const raw = await chrome.storage.local.get('games');
  return Array.isArray(raw.games) ? raw.games : [];
}

export async function getHistory() {
  const raw = await chrome.storage.local.get('history');
  return Array.isArray(raw.history) ? raw.history : [];
}

export async function getScannerState() {
  const raw = await chrome.storage.local.get('scannerState');
  return sanitizeScannerState(raw.scannerState);
}

export async function getClaimQueue() {
  const raw = await chrome.storage.local.get('claimQueue');
  return sanitizeClaimQueue(raw.claimQueue);
}

/** Read a consistent snapshot with every key sanitised and present. */
export async function getFullState() {
  const raw = await chrome.storage.local.get(null);
  return {
    userProfile: sanitizeProfile(raw.userProfile),
    settings: sanitizeSettings(raw.settings),
    platforms: sanitizePlatforms(raw.platforms),
    games: Array.isArray(raw.games) ? raw.games : [],
    history: Array.isArray(raw.history) ? raw.history : [],
    scannerState: sanitizeScannerState(raw.scannerState),
    claimQueue: sanitizeClaimQueue(raw.claimQueue),
  };
}

/** Broadcast a lightweight runtime event to open dashboard views. */
export function broadcast(event, payload = {}) {
  const message = { type: 'GD_BROADCAST', event, payload };
  try {
    const maybePromise = chrome.runtime.sendMessage(message);
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
    }
  } catch {
    // No dashboard open — that is perfectly fine.
  }
}

export { STORAGE_KEYS as KEYS };