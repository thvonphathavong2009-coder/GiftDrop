/**
 * Steam adapter.
 *
 * 1. Search the public store for specials with maxprice=free.
 * 2. Keep only rows showing -100% / free final price.
 * 3. Verify each product with appdetails: type game (or DLC when includeDlc),
 *    positive original price, final 0, 100% discount (rules out permanent F2P).
 * 4. Verify the store page marks it as a free-to-keep promotion and read the
 *    exact `free_to_keep_ends` Unix timestamp embedded in the page.
 *
 * The search endpoint is required-host permission, so Steam storefront claim
 * automation needs no optional site access.
 */

import { formatMoney } from '../../shared/constants.js';
import {
  decodeHtmlEntities,
  fetchJson,
  fetchText,
  mapLimit,
  normalizeCandidate,
  stripHtml,
  truncate,
  toHttpsUrl,
} from './common.js';
import { fetchGamerPowerCandidates as fetchSteamFallback } from './gamerpower.js';

export const STEAM_SEARCH_URL =
  'https://store.steampowered.com/search/results/?query&start=0&count=50&maxprice=free&specials=1&infinite=1&cc=us&l=english';

export function parseSteamSearchRows(resultsHtml) {
  const html = String(resultsHtml || '');
  const rows = html.match(/<a\b[^>]*class="[^"]*search_result_row[^"]*"[\s\S]*?<\/a>/gi) || [];
  const parsed = [];
  for (const row of rows) {
    const appid = row.match(/data-ds-appid="(\d+)"/i)?.[1];
    if (!appid) continue;
    const discount = Number(
      row.match(/data-discount="(\d+)"/i)?.[1] ||
        row.match(/discount_pct[^>]*>\s*-\s*(\d+)\s*%/i)?.[1] ||
        0,
    );
    const finalPriceText = stripHtml(row.match(/class="[^"]*discount_final_price[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
    const titleHtml = row.match(/<span[^>]*class="title"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || '';
    const title = stripHtml(titleHtml);
    if (!title) continue;
    const coverMatch = row.match(/<img\b[^>]*\bsrc="([^"]+)"/i)?.[1] || '';
    const cover = decodeHtmlEntities(coverMatch);
    const finalIsZero = /\bfree\b|\$\s?0(?:\.00)?\b|€\s?0[.,]00|£\s?0\.00/i.test(finalPriceText);
    if (discount < 100 && !finalIsZero) continue;
    parsed.push({ appid, title, cover, discount, finalPriceText });
  }
  return parsed;
}

export function extractSteamFreeToKeep(html) {
  const page = String(html || '');
  const endMatch =
    page.match(/free_to_keep_ends(?:&quot;|")\s*:\s*(\d{10,13})/i) ||
    page.match(/data-free-to-keep-ends="(\d{10,13})"/i);
  if (!endMatch) return null;
  let endNumber = Number(endMatch[1]);
  if (!Number.isFinite(endNumber) || endNumber <= 0) return null;
  if (endNumber < 1e12) endNumber *= 1000;
  const flagged =
    /is_free_to_keep(?:&quot;|")\s*:\s*(?:1|true)/i.test(page) ||
    /free to keep when you get it before/i.test(page);
  if (!flagged) return null;
  return { expiresAt: endNumber };
}

async function verifySteamRow(row, { now, includeDlc }) {
  const appid = row.appid;
  const detailsJson = await fetchJson(
    `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appid)}&cc=us&l=english`,
    { timeoutMs: 18000 },
  );
  const entry = detailsJson && detailsJson[appid];
  if (!entry || entry.success !== true || !entry.data) return { candidate: null, failure: true };
  const data = entry.data;
  const type = String(data.type || '').toLowerCase();
  const kind = type === 'dlc' ? 'dlc' : type === 'game' ? 'game' : 'unsupported';
  if (kind === 'unsupported') return { candidate: null, failure: false };
  if (kind === 'dlc' && !includeDlc) return { candidate: null, failure: false };

  const price = data.price_overview;
  if (!price) return { candidate: null, failure: false }; // Permanent F2P has no paid price overview.
  const initial = Number(price.initial);
  const final = Number(price.final);
  const discountPercent = Number(price.discount_percent);
  if (!Number.isFinite(initial) || initial <= 0) return { candidate: null, failure: false };
  if (!Number.isFinite(final) || final !== 0) return { candidate: null, failure: false };
  if (!Number.isFinite(discountPercent) || discountPercent < 100) return { candidate: null, failure: false };

  const storeUrl = `https://store.steampowered.com/app/${appid}/`;
  const pageHtml = await fetchText(`${storeUrl}?cc=us&l=english`, { timeoutMs: 18000 });
  const freeInfo = extractSteamFreeToKeep(pageHtml);
  if (!freeInfo || !Number.isFinite(freeInfo.expiresAt) || freeInfo.expiresAt <= now) {
    return { candidate: null, failure: false };
  }

  const currency = price.currency || 'USD';
  const originalPrice = initial / 100;
  const title = String(data.name || row.title || '').trim();
  const cover = toHttpsUrl(data.header_image || data.capsule_image || row.cover || '');
  const description = truncate(stripHtml(data.short_description || data.about_the_game || ''), 280);
  const candidate = normalizeCandidate(
    {
      platform: 'steam',
      externalId: appid,
      title,
      cover,
      description,
      originalPrice,
      originalPriceFormatted: formatMoney(originalPrice, currency),
      currency,
      finalPrice: 0,
      discountPercent: 100,
      expiresAt: freeInfo.expiresAt,
      isTemporary: true,
      kind,
      source: 'steam-store',
      claimUrl: storeUrl,
      storeUrl,
      seller: Array.isArray(data.developers) ? data.developers.join(', ') : 'Steam',
      extra: { steamAppId: appid, steamType: type },
    },
    now,
  );
  return { candidate, failure: false };
}

/**
 * @returns {Promise<{candidates: object[], source: string, warnings: string[]}>}
 */
export async function fetchSteamCandidates({ includeDlc = false, now = Date.now() } = {}) {
  let searchJson;
  try {
    searchJson = await fetchJson(STEAM_SEARCH_URL, { timeoutMs: 20000 });
    if (!searchJson || typeof searchJson !== 'object' || typeof searchJson.results_html !== 'string') {
      throw new Error('Unexpected Steam search response');
    }
  } catch (error) {
    // Official search failed: use GamerPower Steam list (still strict-filtered).
    const candidates = await fetchSteamFallback(
      { slug: 'steam', platform: 'steam', requiredPlatformTokens: ['steam'] },
      now,
    );
    return {
      candidates,
      source: 'gamerpower-fallback',
      warnings: [`Steam search unavailable: ${error.message}`],
    };
  }

  const rows = parseSteamSearchRows(searchJson.results_html);
  if (!rows.length) return { candidates: [], source: 'steam-store', warnings: [] };

  let failures = 0;
  const warnings = [];
  const results = await mapLimit(rows, 3, async (row) => {
    try {
      const result = await verifySteamRow(row, { now, includeDlc });
      if (result.failure) failures += 1;
      return result.candidate;
    } catch (error) {
      failures += 1;
      warnings.push(`Steam app ${row.appid}: ${truncate(error.message || 'details unavailable', 80)}`);
      return null;
    }
  });

  if (failures >= rows.length && rows.length > 0) {
    // Every detail request failed — keep cached games and surface an error.
    try {
      const candidates = await fetchSteamFallback(
        { slug: 'steam', platform: 'steam', requiredPlatformTokens: ['steam'] },
        now,
      );
      return { candidates, source: 'gamerpower-fallback', warnings };
    } catch {
      throw new Error('Steam product details are unavailable');
    }
  }

  return {
    candidates: results.filter(Boolean),
    source: 'steam-store',
    warnings,
  };
}