/** Shared helpers for GiftDrop's public storefront feed adapters. */

import { formatMoney, normalizeText } from '../../shared/constants.js';

export const DEFAULT_FETCH_TIMEOUT_MS = 22000;

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchResponse(url, { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, headers = {}, method = 'GET', body, credentials = 'omit' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const finalHeaders = {
      Accept: 'application/json, text/plain, */*',
      ...headers,
    };
    const response = await fetch(url, {
      method,
      body,
      headers: finalHeaders,
      credentials,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response;
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, options = {}) {
  const response = await fetchResponse(url, options);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Feed returned invalid JSON');
  }
}

export async function fetchText(url, options = {}) {
  const response = await fetchResponse(url, {
    ...options,
    headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', ...(options.headers || {}) },
  });
  return response.text();
}

export function decodeHtmlEntities(input) {
  return String(input == null ? '' : input)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

export function stripHtml(input) {
  return decodeHtmlEntities(String(input == null ? '' : input).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(text, max = 280) {
  const value = String(text == null ? '' : text).trim();
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function toHttpsUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('http://')) return `https://${raw.slice(7)}`;
  return raw;
}

export function parseCurrencyFromWorth(worth) {
  const text = String(worth || '');
  if (text.includes('€')) return 'EUR';
  if (text.includes('£')) return 'GBP';
  if (text.includes('¥')) return 'JPY';
  if (text.includes('$')) return 'USD';
  return 'USD';
}

/** Parse "$6.99" / "€19,99" / "6.99 USD" into a number. Returns 0 for N/A. */
export function parseMoneyNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value == null ? '' : value).replace(/\u00a0/g, ' ').trim();
  if (!text || /^n\/a$/i.test(text)) return 0;
  let normalized = text.replace(/[^\d.,-]/g, '');
  if (normalized.includes(',') && normalized.includes('.')) {
    // Treat the last separator as the decimal point.
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    const parts = normalized.split(',');
    if (parts.length === 2 && parts[1].length <= 2) normalized = `${parts[0]}.${parts[1]}`;
    else normalized = normalized.replace(/,/g, '');
  }
  const number = Number.parseFloat(normalized);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Parse GamerPower's UTC timestamps ("2026-12-31 23:59:00") or ISO dates.
 * Unknown / N/A dates return NaN so the strict filter drops the item.
 */
export function parseGamerPowerDate(value) {
  if (!value) return NaN;
  const text = String(value).trim();
  if (!text || /^n\/a$/i.test(text)) return NaN;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) {
    return Date.parse(`${text.replace(' ', 'T')}Z`);
  }
  return Date.parse(text);
}

export async function mapLimit(items, limit, worker) {
  const list = Array.isArray(items) ? items : [];
  const results = new Array(list.length);
  let nextIndex = 0;
  const concurrency = Math.max(1, Math.min(limit, list.length || 1));
  async function runner() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= list.length) return;
      results[index] = await worker(list[index], index);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => runner()));
  return results;
}

/**
 * Normalise an adapter candidate to the shape stored in storage.games.
 * The strict filter is applied later by the scanner so it can also check
 * history, enabled platforms and expiry.
 */
export function normalizeCandidate(raw, now = Date.now()) {
  const platform = raw.platform;
  const externalId = String(raw.externalId);
  const originalPrice = Number(raw.originalPrice) || 0;
  const currency = raw.currency || 'USD';
  return {
    id: raw.id || `${platform}:${externalId}`,
    platform,
    externalId,
    title: String(raw.title || '').trim(),
    cover: toHttpsUrl(raw.cover || ''),
    coverIsLocal: false,
    description: truncate(raw.description || '', 280),
    originalPrice,
    originalPriceFormatted: raw.originalPriceFormatted || (originalPrice > 0 ? formatMoney(originalPrice, currency) : ''),
    currency,
    finalPrice: raw.finalPrice == null ? 0 : Number(raw.finalPrice),
    discountPercent: raw.discountPercent == null ? 100 : Number(raw.discountPercent),
    status: 'available',
    expiresAt: Number(raw.expiresAt) || 0,
    isTemporary: raw.isTemporary === true,
    isPermanentFree: raw.isPermanentFree === true,
    kind: raw.kind || 'game',
    source: raw.source || 'feed',
    claimUrl: toHttpsUrl(raw.claimUrl || raw.storeUrl || ''),
    storeUrl: toHttpsUrl(raw.storeUrl || raw.claimUrl || ''),
    seller: raw.seller || '',
    released: raw.released || '',
    demo: false,
    discoveredAt: now,
    updatedAt: now,
    actionReason: null,
    claimError: '',
    claimTabId: null,
    ...(raw.extra && typeof raw.extra === 'object' ? raw.extra : {}),
  };
}

export function normalizedTitleKey(value) {
  return normalizeText(value)
    .replace(/\((?:epic games|steam|gog|xbox[^)]*)\)/g, ' ')
    .replace(/\bgiveaway\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function friendlyError(error) {
  const raw = String(error && error.message ? error.message : error || 'Feed unavailable');
  if (/timed out/i.test(raw)) return 'Feed timed out';
  if (/HTTP \d+/.test(raw)) return `Feed error (${raw.match(/HTTP \d+/)[0]})`;
  if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) return 'Network unavailable';
  if (/invalid JSON/i.test(raw)) return 'Unexpected feed response';
  return truncate(raw.replace(/\s+/g, ' '), 110) || 'Feed unavailable';
}