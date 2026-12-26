/**
 * GamerPower public giveaway API adapter.
 * Used as Xbox's primary public feed, as an original-price cross-check for the
 * Epic official feed, and as a fallback when another official feed is down.
 */

import { formatMoney } from '../../shared/constants.js';
import {
  fetchJson,
  normalizeCandidate,
  normalizedTitleKey,
  parseCurrencyFromWorth,
  parseGamerPowerDate,
  parseMoneyNumber,
  stripHtml,
  truncate,
  toHttpsUrl,
} from './common.js';

const GP_ENDPOINT = 'https://www.gamerpower.com/api/giveaways?platform=';

export function cleanGamerPowerTitle(title) {
  return String(title || '')
    .replace(/\s*\((?:Epic Games Store|Epic Games|Steam|GOG|Xbox[^)]*)\)\s*Giveaway\s*$/i, '')
    .replace(/\s+Giveaway\s*$/i, '')
    .trim();
}

export async function fetchGamerPowerRaw(slug, options = {}) {
  const data = await fetchJson(`${GP_ENDPOINT}${encodeURIComponent(slug)}`, {
    timeoutMs: options.timeoutMs || 18000,
  });
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    if (Number(data.status) === 0) return [];
    if (Array.isArray(data.giveaways)) return data.giveaways;
    if (Array.isArray(data.data)) return data.data;
  }
  throw new Error('Unexpected GamerPower response');
}

/**
 * @param {object[]} items raw GamerPower entries
 * @param {{platform: string, requiredPlatformTokens?: string[]}} options
 * @param {number} [now]
 */
export function buildGamerPowerCandidates(items, { platform, requiredPlatformTokens = [] }, now = Date.now()) {
  const candidates = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const rawTitle = String(item.title || '').trim();
    const type = String(item.type || '').trim().toLowerCase();
    if (!rawTitle || type !== 'game') continue;
    if (/\b(?:key giveaway|gift pack key|beta key|playtest|demo)\b/i.test(rawTitle)) continue;

    const platformText = Array.isArray(item.platforms) ? item.platforms.join(', ') : String(item.platforms || '');
    const haystack = platformText.toLowerCase();
    if (requiredPlatformTokens.some((token) => !haystack.includes(String(token).toLowerCase()))) continue;

    const worth = String(item.worth || '').trim();
    const originalPrice = parseMoneyNumber(worth);
    if (!Number.isFinite(originalPrice) || originalPrice <= 0) continue;

    const expiresAt = parseGamerPowerDate(item.end_date);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) continue;

    const claimUrl = toHttpsUrl(item.open_giveaway_url || item.open_giveaway || item.gamerpower_url || '');
    const storeUrl = toHttpsUrl(item.gamerpower_url || claimUrl || '');
    if (!claimUrl) continue;

    const currency = parseCurrencyFromWorth(worth);
    const title = cleanGamerPowerTitle(rawTitle) || rawTitle;
    const externalId = `gp-${item.id != null ? item.id : normalizedTitleKey(title)}`;
    candidates.push(
      normalizeCandidate(
        {
          platform,
          externalId,
          title,
          cover: toHttpsUrl(item.image || item.thumbnail || ''),
          description: truncate(stripHtml(item.description || ''), 280),
          originalPrice,
          originalPriceFormatted: formatMoney(originalPrice, currency),
          currency,
          finalPrice: 0,
          discountPercent: 100,
          expiresAt,
          isTemporary: true,
          kind: 'game',
          source: 'gamerpower',
          claimUrl,
          storeUrl,
          extra: { gamerPowerType: item.type || '', gamerPowerUrl: toHttpsUrl(item.gamerpower_url || '') },
        },
        now,
      ),
    );
  }
  return candidates;
}

export async function fetchGamerPowerCandidates({ slug, platform, requiredPlatformTokens = [] }, now = Date.now()) {
  const items = await fetchGamerPowerRaw(slug);
  return buildGamerPowerCandidates(items, { platform, requiredPlatformTokens }, now);
}