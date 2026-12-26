/**
 * Epic Games Store adapter.
 *
 * Primary source: Epic's public freeGamesPromotions feed (no auth required).
 * The static feed reports `price.totalPrice.originalPrice = 0` for active free
 * promotions, so the original paid value is cross-checked against GamerPower's
 * Epic feed (same title, Game type, PC + Epic platforms, numeric worth).
 * Candidates without a positive, verifiable original price are deliberately
 * dropped by the strict filter.
 *
 * If the official feed is unreachable, GamerPower's Epic list is used as a
 * fallback and still passes through the same strict filter.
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
import { buildGamerPowerCandidates, cleanGamerPowerTitle, fetchGamerPowerRaw } from './gamerpower.js';

export const EPIC_FEED_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US';

function coverFromElement(element) {
  const images = Array.isArray(element.keyImages) ? element.keyImages : [];
  const order = ['OfferImageWide', 'DieselStoreFrontWide', 'OfferImageTall', 'Thumbnail'];
  for (const type of order) {
    const image = images.find((item) => item && item.type === type && item.url);
    if (image) return toHttpsUrl(image.url);
  }
  return toHttpsUrl(images.find((item) => item && item.url)?.url || '');
}

function activePromo(promotions, now) {
  const groups = Array.isArray(promotions?.promotionalOffers) ? promotions.promotionalOffers : [];
  let best = null;
  for (const group of groups) {
    const offers = Array.isArray(group?.promotionalOffers) ? group.promotionalOffers : [];
    for (const offer of offers) {
      const startMs = Date.parse(offer?.startDate || '');
      const endMs = Date.parse(offer?.endDate || '');
      const percentage = Number(offer?.discountSetting?.discountPercentage);
      const discountType = String(offer?.discountSetting?.discountType || '').toUpperCase();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
      if (startMs > now || endMs <= now) continue;
      if (discountType && discountType !== 'PERCENTAGE') continue;
      // Epic represents a 100%-off giveaway as discountPercentage 0.
      if (percentage !== 0 && percentage !== 100) continue;
      if (!best || endMs > best.endMs) best = { startMs, endMs };
    }
  }
  return best;
}

function staticOriginalPrice(totalPrice) {
  const fmt = totalPrice?.fmtPrice?.originalPrice;
  if (fmt != null) {
    const parsed = parseMoneyNumber(fmt);
    if (parsed > 0) return parsed;
  }
  const raw = Number(totalPrice?.originalPrice);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  // The backend's numeric price fields are in minor units.
  return raw >= 100 ? raw / 100 : raw;
}

function epicKind(element) {
  const offerType = String(element?.offerType || '').toUpperCase();
  if (offerType.includes('ADD_ON') || offerType.includes('DLC')) return 'dlc';
  const categories = Array.isArray(element?.categories) ? element.categories : [];
  for (const category of categories) {
    const path = String(category?.path || '').toLowerCase();
    if (path.includes('addon') || path.includes('dlc')) return 'dlc';
  }
  return 'game';
}

function buildGamerPowerPriceMap(items) {
  const map = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    if (String(item.type || '').toLowerCase() !== 'game') continue;
    const rawTitle = String(item.title || '').trim();
    if (!rawTitle) continue;
    const worth = String(item.worth || '').trim();
    const originalPrice = parseMoneyNumber(worth);
    if (!Number.isFinite(originalPrice) || originalPrice <= 0) continue;
    const platforms = (Array.isArray(item.platforms) ? item.platforms.join(', ') : String(item.platforms || '')).toLowerCase();
    if (!platforms.includes('pc') || !platforms.includes('epic')) continue;
    if (/\b(?:key giveaway|gift pack key|beta key|playtest|demo)\b/i.test(rawTitle)) continue;
    // A promoted paid game should have a known future end date; ignore stale rows.
    const endMs = parseGamerPowerDate(item.end_date);
    if (Number.isFinite(endMs) && endMs <= Date.now()) continue;
    const currency = parseCurrencyFromWorth(worth);
    const meta = { originalPrice, currency, worth };
    map.set(normalizedTitleKey(cleanGamerPowerTitle(rawTitle)), meta);
    map.set(normalizedTitleKey(rawTitle), meta);
  }
  return map;
}

function slugFromElement(element) {
  let slug = element.productSlug;
  if (Array.isArray(slug)) slug = '';
  if (typeof slug !== 'string') slug = '';
  slug = slug.trim().replace(/\/home$/i, '').replace(/^\/+|\/+$/g, '');
  if (!slug) {
    slug = String(element.urlSlug || '').trim();
  }
  return slug;
}

/**
 * @returns {Promise<{candidates: object[], source: string, warnings: string[]}>}
 */
export async function fetchEpicCandidates({ now = Date.now() } = {}) {
  const [officialResult, gpResult] = await Promise.allSettled([
    fetchJson(EPIC_FEED_URL, { timeoutMs: 20000 }),
    fetchGamerPowerRaw('epic-games-store', { timeoutMs: 18000 }),
  ]);

  const gpItems = gpResult.status === 'fulfilled' ? gpResult.value : [];

  if (officialResult.status === 'rejected') {
    if (gpResult.status !== 'fulfilled') {
      throw new Error('Epic official feed and GamerPower fallback are both unreachable');
    }
    const candidates = buildGamerPowerCandidates(
      gpItems,
      { platform: 'epic', requiredPlatformTokens: ['pc', 'epic'] },
      now,
    );
    return { candidates, source: 'gamerpower-fallback', warnings: [] };
  }

  const elements = officialResult.value?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) {
    if (gpResult.status === 'fulfilled') {
      const candidates = buildGamerPowerCandidates(
        gpItems,
        { platform: 'epic', requiredPlatformTokens: ['pc', 'epic'] },
        now,
      );
      return {
        candidates,
        source: 'gamerpower-fallback',
        warnings: ['Epic official feed returned an unexpected shape; used fallback.'],
      };
    }
    throw new Error('Epic feed returned an unexpected response');
  }

  const priceMap = buildGamerPowerPriceMap(gpItems);
  const candidates = [];
  let activePromoCount = 0;
  let missingPriceCount = 0;

  for (const element of elements) {
    if (!element || typeof element !== 'object') continue;
    const promo = activePromo(element.promotions, now);
    if (!promo) continue;
    activePromoCount += 1;

    const title = String(element.title || '').trim();
    const slug = slugFromElement(element);
    if (!title || !slug) continue;

    const totalPrice = element.price?.totalPrice || {};
    let originalPrice = staticOriginalPrice(totalPrice);
    let currency = totalPrice.currencyCode || 'USD';
    if (!(originalPrice > 0)) {
      const meta = priceMap.get(normalizedTitleKey(title));
      if (meta) {
        originalPrice = meta.originalPrice;
        currency = meta.currency;
      }
    }
    if (!(originalPrice > 0)) {
      missingPriceCount += 1;
      continue;
    }

    const finalPrice = Number(totalPrice.discountPrice || 0);
    if (Number.isFinite(finalPrice) && finalPrice > 0) continue;

    const storeUrl = `https://store.epicgames.com/en-US/p/${slug}`;
    const externalId = String(element.id || `${slug}-${promo.endMs}`);
    candidates.push(
      normalizeCandidate(
        {
          platform: 'epic',
          externalId,
          title,
          cover: coverFromElement(element),
          description: truncate(stripHtml(element.description || ''), 280),
          originalPrice,
          originalPriceFormatted: formatMoney(originalPrice, currency),
          currency,
          finalPrice: 0,
          discountPercent: 100,
          expiresAt: promo.endMs,
          isTemporary: true,
          kind: epicKind(element),
          source: 'epic-official',
          claimUrl: storeUrl,
          storeUrl,
          seller: element.seller?.name || 'Epic Games Store',
          extra: { epicNamespace: element.namespace || '', epicOfferId: element.id || '' },
        },
        now,
      ),
    );
  }

  const warnings = [];
  if (gpResult.status === 'rejected' && activePromoCount > 0) {
    warnings.push('Epic price cross-check unavailable; unverified prices were skipped.');
  } else if (activePromoCount > 0 && missingPriceCount > 0 && candidates.length === 0) {
    warnings.push('Epic promos found, but none had a verified original price.');
  }

  return { candidates, source: 'epic-official', warnings };
}