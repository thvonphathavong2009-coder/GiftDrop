/**
 * GiftDrop — strict "genuine temporary 100% off paid game" filter.
 *
 * A candidate only passes when ALL of these are true:
 *   - its platform is enabled / allowed
 *   - originalPrice > 0 (real paid product, not permanent F2P)
 *   - finalPrice === 0 and discountPercent >= 100
 *   - it is explicitly flagged as a temporary promotion
 *   - it has a known, future expiry timestamp
 *   - it is not a demo, playtest, beta, trial or free-weekend offer
 *   - it is a game (standalone DLC only when includeDlc === true)
 *   - its ID is not already in claim history
 */

import { PLATFORM_IDS, PLATFORMS, normalizeText } from '../../shared/constants.js';

// These are never accepted, even when includeDlc is ON.
const ALWAYS_EXCLUDED_TITLE = /\b(demo|playtest|play test|beta|closed alpha|open alpha|technical alpha|alpha test|technical test|network test|stress test|free weekend|weekend trial|trial version|trial edition|free trial)\b/i;

// DLC-like titles that may occasionally slip through a feed with kind "game".
const DLC_TITLE_HINT = /(?:\bdlc\b|\bseason pass\b|\bexpansion pass\b|\bstarter pack\b|\bsoundtrack\b|\bcosmetic (?:pack|bundle)\b|\bcurrency (?:pack|bundle)\b|\bpoints (?:pack|bundle)\b|\bcharacter pack\b)/i;

export function isExcludedTitle(title, kind = 'game', includeDlc = false) {
  const normalized = normalizeText(title);
  if (!normalized) return true;
  if (ALWAYS_EXCLUDED_TITLE.test(normalized)) return true;
  if (DLC_TITLE_HINT.test(normalized)) {
    if (kind === 'dlc' || !includeDlc) return true;
  }
  return false;
}

/**
 * @param {object[]} candidates raw/normalised candidates from adapters
 * @param {object} options
 * @param {boolean} [options.includeDlc=false]
 * @param {number} [options.now=Date.now()]
 * @param {Iterable<string>} [options.historyIds=[]]
 * @param {string[]} [options.enabledPlatforms=PLATFORM_IDS]
 * @returns {object[]} accepted candidates sorted by soonest expiry
 */
export function applyStrictFilter(candidates, options = {}) {
  const {
    includeDlc = false,
    now = Date.now(),
    historyIds = [],
    enabledPlatforms = PLATFORM_IDS,
  } = options || {};

  const historySet = historyIds instanceof Set ? historyIds : new Set(historyIds || []);
  const enabledSet = new Set(enabledPlatforms || []);
  const seen = new Set();
  const accepted = [];

  for (const candidate of candidates || []) {
    if (!candidate || typeof candidate !== 'object') continue;

    const platform = candidate.platform;
    if (!PLATFORM_IDS.includes(platform) || !PLATFORMS[platform]) continue;
    if (!enabledSet.has(platform)) continue;

    const id = candidate.id || `${platform}:${candidate.externalId}`;
    if (!id || historySet.has(id) || seen.has(id)) continue;

    const title = String(candidate.title || '').trim();
    if (!title) continue;

    const kind = candidate.kind === 'dlc' ? 'dlc' : 'game';
    if (candidate.kind && !['game', 'dlc', 'pack'].includes(candidate.kind)) continue;
    if (kind === 'dlc' && !includeDlc) continue;
    if (isExcludedTitle(title, kind, includeDlc)) continue;
    if (candidate.isPermanentFree === true || candidate.isFreeToPlay === true) continue;
    if (candidate.isTemporary !== true) continue;

    const originalPrice = Number(candidate.originalPrice);
    if (!Number.isFinite(originalPrice) || originalPrice <= 0) continue;

    const finalPrice = Number(candidate.finalPrice == null ? 0 : candidate.finalPrice);
    if (finalPrice !== 0) continue;

    const discountPercent = Number(candidate.discountPercent);
    if (!Number.isFinite(discountPercent) || discountPercent < 100) continue;

    const expiresAt = Number(candidate.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) continue;

    seen.add(id);
    accepted.push({ ...candidate, kind });
  }

  accepted.sort((a, b) => Number(a.expiresAt) - Number(b.expiresAt) || String(a.id).localeCompare(String(b.id)));
  return accepted;
}