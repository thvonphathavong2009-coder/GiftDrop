/**
 * Xbox adapter.
 *
 * Microsoft does not expose a reliable public feed for temporary 100%-off
 * paid Xbox games, so GamerPower's Xbox One list is the primary public source.
 * Only Game-type rows with a numeric paid worth, an Xbox platform tag and a
 * known future end date survive buildGamerPowerCandidates + the strict filter.
 */

import { fetchGamerPowerRaw, buildGamerPowerCandidates } from './gamerpower.js';

export const XBOX_FEED_SLUG = 'xbox-one';

/**
 * @returns {Promise<{candidates: object[], source: string, warnings: string[]}>}
 */
export async function fetchXboxCandidates({ now = Date.now() } = {}) {
  const items = await fetchGamerPowerRaw(XBOX_FEED_SLUG, { timeoutMs: 18000 });
  const candidates = buildGamerPowerCandidates(
    items,
    { platform: 'xbox', requiredPlatformTokens: ['xbox'] },
    now,
  );
  return { candidates, source: 'gamerpower-xbox', warnings: [] };
}