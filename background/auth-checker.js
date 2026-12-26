/**
 * GiftDrop — local-only login detector.
 *
 * Reads Chrome's own cookie jar via chrome.cookies to decide whether a
 * storefront session is present. Cookie values NEVER leave this module:
 * we only return logged_in / logged_out / unknown plus a timestamp.
 * No network request is made here and no credential is stored.
 */

import { PLATFORM_IDS } from '../shared/constants.js';

const EPIC_SESSION_RE = /^(?:EPIC_BEARER_TOKEN|EPIC_SESSION(?:_|$)|EPIC_DEVICE_AUTH|EPIC_ACCOUNT_SESSION)/i;
const STEAM_SESSION_RE = /^steamLoginSecure$/i;
const GOG_SESSION_RE = /^(?:galaxyweb_session|galaxyweb_user_info|galaxyweb_uid|galaxyweb_token)$/i;
const XBOX_SESSION_RE = /^(?:MSPAuth|RPSSecAuth|__Host-MSAAUTH|__Host-MSAAUTHP|XboxLive)$/i;

function hasUsableCookie(cookies, pattern) {
  if (!Array.isArray(cookies)) return false;
  return cookies.some(
    (cookie) =>
      cookie &&
      typeof cookie.name === 'string' &&
      pattern.test(cookie.name) &&
      typeof cookie.value === 'string' &&
      cookie.value.trim().length > 0,
  );
}

async function cookiesFor(query) {
  try {
    const cookies = await chrome.cookies.getAll(query);
    return Array.isArray(cookies) ? cookies : [];
  } catch (error) {
    const wrapped = new Error('Cookie store unavailable');
    wrapped.cause = error;
    throw wrapped;
  }
}

async function checkEpic() {
  const cookies = await cookiesFor({ domain: 'epicgames.com' });
  return { status: hasUsableCookie(cookies, EPIC_SESSION_RE) ? 'logged_in' : 'logged_out', method: 'cookies' };
}

async function checkSteam() {
  const cookies = await cookiesFor({ url: 'https://store.steampowered.com/' });
  return { status: hasUsableCookie(cookies, STEAM_SESSION_RE) ? 'logged_in' : 'logged_out', method: 'cookies' };
}

async function checkGog() {
  const cookies = await cookiesFor({ domain: 'gog.com' });
  return { status: hasUsableCookie(cookies, GOG_SESSION_RE) ? 'logged_in' : 'logged_out', method: 'cookies' };
}

async function checkXbox() {
  const urls = [
    'https://login.live.com/',
    'https://www.microsoft.com/',
    'https://www.xbox.com/',
    'https://login.microsoftonline.com/',
  ];
  const results = await Promise.all(urls.map((url) => cookiesFor({ url })));
  const merged = [];
  const seen = new Set();
  for (const cookie of results.flat()) {
    const key = `${cookie.name}|${cookie.domain}|${cookie.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(cookie);
  }
  return { status: hasUsableCookie(merged, XBOX_SESSION_RE) ? 'logged_in' : 'logged_out', method: 'cookies' };
}

const CHECKERS = {
  epic: checkEpic,
  steam: checkSteam,
  xbox: checkXbox,
  gog: checkGog,
};

/**
 * @param {string} platform
 * @returns {Promise<{platform: string, status: 'logged_in'|'logged_out'|'unknown', checkedAt: number, method: string}>}
 */
export async function checkPlatformAuth(platform) {
  const checkedAt = Date.now();
  const checker = CHECKERS[platform];
  if (!checker) return { platform, status: 'unknown', checkedAt, method: 'none' };
  try {
    const result = await checker();
    return { platform, status: result.status, checkedAt, method: result.method };
  } catch {
    return { platform, status: 'unknown', checkedAt, method: 'cookies' };
  }
}

/**
 * @param {string[]} [platformIds]
 * @returns {Promise<Record<string, {status: string, checkedAt: number, method: string}>>}
 */
export async function checkAllAuth(platformIds = PLATFORM_IDS) {
  const ids = Array.from(new Set((platformIds || []).filter((id) => PLATFORM_IDS.includes(id))));
  const entries = await Promise.all(ids.map(async (id) => [id, await checkPlatformAuth(id)]));
  return Object.fromEntries(entries);
}