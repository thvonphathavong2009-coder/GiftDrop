/**
 * GOG adapter.
 *
 * Primary official sources:
 *   1. The home page "sections" feed — a GIVEAWAY_SECTION exposes the current
 *      free game and its endDate; its paid base price is checked via GOG's
 *      product prices API before it can pass the strict filter.
 *   2. The public catalog filtered to discounted, zero-final-price products.
 *      Catalog entries are only accepted when the feed supplies an explicit
 *      future promotion end timestamp (otherwise we cannot prove it is a
 *      time-limited 100% off offer, so it is skipped).
 *
 * If both official feeds are unreachable, GamerPower's GOG list is used as a
 * fallback and still passes through the strict filter.
 */

import { formatMoney } from '../../shared/constants.js';
import {
  fetchJson,
  normalizeCandidate,
  parseMoneyNumber,
  stripHtml,
  truncate,
  toHttpsUrl,
} from './common.js';
import { fetchGamerPowerCandidates } from './gamerpower.js';

export const GOG_SECTIONS_URL = 'https://sections.gog.com/v1/pages/2f?locale=en-US&countryCode=US&currencyCode=USD';
export const GOG_CATALOG_URL =
  'https://catalog.gog.com/v1/catalog?limit=48&price=between:0,0&discounted=eq:true&productType=in:game,pack,dlc&order=desc:trending&locale=en-US&countryCode=US&currencyCode=USD';

function timestampFromValue(value) {
  if (value == null) return NaN;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return NaN;
    if (value > 1e12) return value;
    if (value > 1e9) return value * 1000;
    return NaN;
  }
  const text = String(value).trim();
  if (!text) return NaN;
  if (/^\d{10,13}$/.test(text)) {
    const n = Number(text);
    return n > 1e12 ? n : n > 1e9 ? n * 1000 : NaN;
  }
  return Date.parse(text);
}

/** GOG's price API returns strings like "999 USD" (minor units) or "0 USD". */
export function parseGogPrice(value, fallbackCurrency = 'USD') {
  const text = String(value == null ? '' : value).trim();
  if (!text) return { amount: NaN, currency: fallbackCurrency };
  const parts = text.split(/\s+/);
  const numberText = parts[0] || '';
  let amount = parseMoneyNumber(numberText);
  // "999 USD" means 9.99; a decimal point means it is already a major unit.
  if (!numberText.includes('.') && !numberText.includes(',')) amount = amount / 100;
  return { amount, currency: parts[1] || fallbackCurrency };
}

function gamePageUrl(slug, storeLink) {
  const link = toHttpsUrl(storeLink || '');
  try {
    const parsed = new URL(link);
    if (parsed.hostname === 'www.gog.com' || parsed.hostname === 'gog.com') return link;
  } catch {
    // Fall through to the canonical URL below.
  }
  return `https://www.gog.com/en/game/${encodeURIComponent(String(slug || ''))}`;
}

function pickProductCover(product, props) {
  return toHttpsUrl(
    product?.coverHorizontal ||
      product?.cover || product?.image ||
      props?.coverHorizontal ||
      props?.image ||
      '',
  );
}

function extractCatalogExpiry(product) {
  const discount = product?.price?.discount;
  const candidates = [
    product?.expiresAt,
    product?.endsAt,
    product?.endDate,
    product?.validUntil,
    product?.promoEndDate,
    product?.promotionEndDate,
    discount && typeof discount === 'object' ? discount.endDate : null,
    discount && typeof discount === 'object' ? discount.endsAt : null,
    discount && typeof discount === 'object' ? discount.validUntil : null,
    discount && typeof discount === 'object' ? discount.endTime : null,
    discount && typeof discount === 'object' ? discount.end : null,
  ];
  for (const value of candidates) {
    const ms = timestampFromValue(value);
    if (Number.isFinite(ms)) return ms;
  }
  return NaN;
}

async function lookupGogPrice(productId) {
  const json = await fetchJson(`https://api.gog.com/products/${encodeURIComponent(productId)}/prices?countryCode=US`, {
    timeoutMs: 16000,
  });
  const price = json?._embedded?.prices?.[0];
  if (!price) return null;
  const base = parseGogPrice(price.basePrice);
  const final = parseGogPrice(price.finalPrice, base.currency);
  return { base, final };
}

async function buildGiveawayCandidates(sectionsData, now) {
  const candidates = [];
  const warnings = [];
  const sections = Array.isArray(sectionsData?.sections) ? sectionsData.sections : [];
  const giveawaySections = sections.filter(
    (section) => section && typeof section === 'object' && String(section.sectionType || '').toUpperCase() === 'GIVEAWAY_SECTION',
  );

  for (const section of giveawaySections) {
    const sectionId = section.sectionId;
    if (!sectionId) continue;
    try {
      const detail = await fetchJson(
        `https://sections.gog.com/v1/pages/2f/sections/${encodeURIComponent(sectionId)}?locale=en-US&countryCode=US&currencyCode=USD`,
        { timeoutMs: 16000 },
      );
      const props = detail?.properties || {};
      const product = props.product;
      if (!product || !product.id) continue;

      const expiresAt = timestampFromValue(
        props.endDate || props.end_date || props.endsAt || product.endDate || detail?.endDate,
      );
      if (!Number.isFinite(expiresAt) || expiresAt <= now) continue;

      let priceInfo = null;
      try {
        priceInfo = await lookupGogPrice(product.id);
      } catch (error) {
        warnings.push(`GOG price check failed for ${product.title || product.id}`);
      }
      if (!priceInfo) continue;
      const baseAmount = priceInfo.base.amount;
      const finalAmount = priceInfo.final.amount;
      if (!Number.isFinite(baseAmount) || baseAmount <= 0) continue;
      if (!Number.isFinite(finalAmount) || finalAmount !== 0) continue;

      const slug = product.slug || String(product.id);
      const storeUrl = gamePageUrl(slug, product.storeLink);
      const kind = String(product.productType || '').toLowerCase() === 'dlc' ? 'dlc' : 'game';
      const currency = priceInfo.base.currency || 'USD';
      candidates.push(
        normalizeCandidate(
          {
            platform: 'gog',
            externalId: String(product.id),
            title: String(product.title || '').trim(),
            cover: pickProductCover(product, props),
            description: truncate(stripHtml(props.description || product.description || ''), 280),
            originalPrice: baseAmount,
            originalPriceFormatted: formatMoney(baseAmount, currency),
            currency,
            finalPrice: 0,
            discountPercent: 100,
            expiresAt,
            isTemporary: true,
            kind,
            source: 'gog-giveaway',
            claimUrl: storeUrl,
            storeUrl,
            seller: 'GOG.com',
            extra: { gogProductId: product.id, gogSlug: slug },
          },
          now,
        ),
      );
    } catch (error) {
      warnings.push(`GOG giveaway section failed: ${truncate(error.message || 'unavailable', 80)}`);
    }
  }
  return { candidates, warnings };
}

function buildCatalogCandidates(catalogData, now) {
  const candidates = [];
  const products = Array.isArray(catalogData?.products) ? catalogData.products : [];
  for (const product of products) {
    if (!product || typeof product !== 'object') continue;
    const price = product.price || {};
    const baseAmount = Number(price.baseMoney?.amount);
    const finalAmount = Number(price.finalMoney?.amount);
    if (!Number.isFinite(baseAmount) || baseAmount <= 0) continue;
    if (!Number.isFinite(finalAmount) || finalAmount !== 0) continue;

    const expiresAt = extractCatalogExpiry(product);
    if (!Number.isFinite(expiresAt) || expiresAt <= now) continue;

    const title = String(product.title || '').trim();
    const slug = product.slug || String(product.id || '');
    if (!title || !slug) continue;
    const storeUrl = gamePageUrl(slug, product.storeLink);
    const kind = String(product.productType || '').toLowerCase() === 'dlc' ? 'dlc' : 'game';
    const currency = price.baseMoney?.currency || 'USD';
    candidates.push(
      normalizeCandidate(
        {
          platform: 'gog',
          externalId: String(product.id),
          title,
          cover: toHttpsUrl(product.coverHorizontal || product.coverVertical || ''),
          description: '',
          originalPrice: baseAmount,
          originalPriceFormatted: formatMoney(baseAmount, currency),
          currency,
          finalPrice: 0,
          discountPercent: 100,
          expiresAt,
          isTemporary: true,
          kind,
          source: 'gog-catalog',
          claimUrl: storeUrl,
          storeUrl,
          seller: 'GOG.com',
          extra: { gogProductId: product.id, gogSlug: slug },
        },
        now,
      ),
    );
  }
  return candidates;
}

/**
 * @returns {Promise<{candidates: object[], source: string, warnings: string[]}>}
 */
export async function fetchGogCandidates({ now = Date.now() } = {}) {
  const [sectionsResult, catalogResult] = await Promise.allSettled([
    fetchJson(GOG_SECTIONS_URL, { timeoutMs: 18000 }),
    fetchJson(GOG_CATALOG_URL, { timeoutMs: 18000 }),
  ]);

  if (sectionsResult.status === 'rejected' && catalogResult.status === 'rejected') {
    try {
      const candidates = await fetchGamerPowerCandidates(
        { slug: 'gog', platform: 'gog', requiredPlatformTokens: ['gog'] },
        now,
      );
      return { candidates, source: 'gamerpower-fallback', warnings: [] };
    } catch {
      throw new Error('GOG official feeds and GamerPower fallback are unreachable');
    }
  }

  const warnings = [];
  const candidates = [];
  let source = 'gog-official';

  if (sectionsResult.status === 'fulfilled') {
    const giveaway = await buildGiveawayCandidates(sectionsResult.value, now);
    candidates.push(...giveaway.candidates);
    warnings.push(...giveaway.warnings);
  } else {
    warnings.push('GOG giveaway sections unavailable');
  }

  if (catalogResult.status === 'fulfilled') {
    candidates.push(...buildCatalogCandidates(catalogResult.value, now));
  } else {
    warnings.push('GOG catalog unavailable');
  }

  // If one official endpoint was unreachable, add GamerPower fallback only if
  // the reachable official endpoint yielded nothing at all; this avoids
  // duplicating official data while still surfacing active GOG giveaways.
  if (candidates.length === 0 && warnings.length > 0) {
    try {
      const fallback = await fetchGamerPowerCandidates(
        { slug: 'gog', platform: 'gog', requiredPlatformTokens: ['gog'] },
        now,
      );
      candidates.push(...fallback);
      if (fallback.length) source = 'gog-official+fallback';
    } catch {
      // Keep warnings; if one official feed worked, an empty result is valid.
    }
  }

  return { candidates, source, warnings };
}