/**
 * GiftDrop — original sample library used ONLY when settings.demoMode is ON.
 * Demo cards are flagged `demo: true` and are never mixed with live store drops
 * in the dashboard's real mode. Covers are original local SVG artwork.
 */

import { formatMoney } from './constants.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const DEMO_SPECS = [
  {
    slug: 'starlight-courier',
    platform: 'epic',
    title: 'Starlight Courier',
    cover: 'starlight-courier.svg',
    description: 'Pilot a tiny interstellar mail ship through hand-painted nebulas, deliver impossible parcels, and mend a few friendships along the way.',
    originalPrice: 24.99,
    expiresIn: 5 * HOUR + 40 * 60 * 1000,
    status: 'available',
    released: '2026',
  },
  {
    slug: 'neon-drift',
    platform: 'steam',
    title: 'Neon Drift',
    cover: 'neon-drift.svg',
    description: 'A synthwave arcade racer about perfect lines, glowing skylines, and chasing one more impossible lap before sunrise.',
    originalPrice: 19.99,
    expiresIn: 11 * HOUR + 20 * 60 * 1000,
    status: 'available',
    released: '2025',
  },
  {
    slug: 'skybound-raiders',
    platform: 'xbox',
    title: 'Skybound Raiders',
    cover: 'skybound-raiders.svg',
    description: 'Captain a patchwork airship across floating islands, recruit a scrappy crew, and outrun the storm at the edge of the map.',
    originalPrice: 24.99,
    expiresIn: 1 * DAY + 7 * HOUR,
    status: 'available',
    released: '2026',
  },
  {
    slug: 'hollow-crown',
    platform: 'gog',
    title: 'Hollow Crown',
    cover: 'hollow-crown.svg',
    description: 'A moody hand-drawn action adventure through a ruined kingdom where every crown carries a curse and every lantern tells a secret.',
    originalPrice: 19.99,
    expiresIn: 2 * DAY + 3 * HOUR,
    status: 'available',
    released: '2025',
  },
  {
    slug: 'petal-potion',
    platform: 'epic',
    title: 'Petal & Potion',
    cover: 'petal-potion.svg',
    description: 'Run a cozy roadside potion stand, brew impossible elixirs from starlit petals, and turn tiny acts of kindness into a blooming village.',
    originalPrice: 14.99,
    expiresIn: 3 * DAY + 5 * HOUR,
    status: 'available',
    released: '2026',
  },
  {
    slug: 'echoes-of-aster',
    platform: 'steam',
    title: 'Echoes of Aster',
    cover: 'echoes-of-aster.svg',
    description: 'Decode the songs of a frozen crystal lake in a quiet, atmospheric puzzle journey about memory, light, and second chances.',
    originalPrice: 29.99,
    expiresIn: 5 * DAY + 2 * HOUR,
    status: 'available',
    released: '2025',
  },
  {
    slug: 'glass-harbor',
    platform: 'gog',
    title: 'Glass Harbor',
    cover: 'glass-harbor.svg',
    description: 'A luminous point-and-click mystery set in a city built from sea glass, where every reflection hides a different version of the truth.',
    originalPrice: 14.99,
    expiresIn: 1 * DAY + 9 * HOUR,
    status: 'claimed',
    released: '2024',
  },
  {
    slug: 'mosslight',
    platform: 'xbox',
    title: 'Mosslight',
    cover: 'mosslight.svg',
    description: 'Guide a curious forest spirit through a bioluminescent woodland, waking ancient mushrooms and outsmarting the things that move in the mist.',
    originalPrice: 17.99,
    expiresIn: 2 * DAY + 2 * HOUR,
    status: 'skipped',
    released: '2026',
  },
  {
    slug: 'ironwood-tactics',
    platform: 'gog',
    title: 'Ironwood Tactics',
    cover: 'ironwood-tactics.svg',
    description: 'A compact turn-based tactics game of shield walls, autumn banners, and clever skirmishes across a hand-illustrated frontier.',
    originalPrice: 21.99,
    expiresIn: 4 * HOUR + 15 * 60 * 1000,
    status: 'action_required',
    released: '2025',
  },
];

const PLATFORM_LINKS = {
  epic: (slug) => `https://store.epicgames.com/en-US/p/${slug}`,
  steam: (slug) => `https://store.steampowered.com/app/${slug}/`,
  xbox: (slug) => `https://www.xbox.com/en-US/games/store/${slug}/`,
  gog: (slug) => `https://www.gog.com/en/game/${slug}`,
};

/**
 * @param {number} [now]
 * @returns {{games: object[], history: object[]}}
 */
export function buildDemoData(now = Date.now()) {
  const games = DEMO_SPECS.map((spec, index) => {
    const id = `demo:${spec.platform}:${spec.slug}`;
    const url = (PLATFORM_LINKS[spec.platform] || PLATFORM_LINKS.epic)(spec.slug);
    const discoveredAt = now - (index + 1) * 17 * 60 * 1000;
    const game = {
      id,
      platform: spec.platform,
      externalId: `demo-${spec.slug}`,
      title: spec.title,
      cover: `assets/covers/${spec.cover}`,
      coverIsLocal: true,
      description: spec.description,
      originalPrice: spec.originalPrice,
      originalPriceFormatted: formatMoney(spec.originalPrice, 'USD'),
      currency: 'USD',
      finalPrice: 0,
      discountPercent: 100,
      status: spec.status,
      expiresAt: now + spec.expiresIn,
      isTemporary: true,
      kind: 'game',
      source: 'demo',
      claimUrl: url,
      storeUrl: url,
      seller: 'GiftDrop demo library',
      released: spec.released,
      demo: true,
      discoveredAt,
      updatedAt: discoveredAt,
      actionReason: null,
      claimError: '',
      claimTabId: null,
    };

    if (spec.status === 'claimed') {
      game.claimedAt = now - 2 * HOUR;
      game.claimMethod = 'manual';
    }
    if (spec.status === 'skipped') {
      game.skippedAt = now - 25 * 60 * 1000;
    }
    if (spec.status === 'action_required') {
      game.actionReason = 'login_required';
      game.claimError = 'Sign in to your GOG account in the storefront tab, then resume.';
    }
    return game;
  });

  const claimed = games.find((g) => g.slug === 'glass-harbor') || games.find((g) => g.status === 'claimed');
  const claimedGame = games.find((g) => g.id === 'demo:gog:glass-harbor') || claimed;
  const history = claimedGame
    ? [
        {
          id: 'demo-history-glass-harbor',
          gameId: claimedGame.id,
          platform: claimedGame.platform,
          title: claimedGame.title,
          originalPrice: claimedGame.originalPrice,
          currency: claimedGame.currency,
          claimedAt: claimedGame.claimedAt || now - 2 * HOUR,
          method: 'manual',
          demo: true,
        },
      ]
    : [];

  return { games, history };
}

export const DEMO_COVER_FALLBACK = 'assets/covers/fallback.svg';

/**
 * Merge freshly built demo metadata with the user's existing demo statuses.
 * - Fresh demo data refreshes expiry timers so the sample library stays alive.
 * - Existing statuses (claimed / skipped / action_required / available) survive
 *   a demo rescan, so a demo claim is not undone by scanning again.
 * - A stale `claiming` state is released back to available unless it belongs
 *   to the currently active claim.
 * - Only demo items are ever returned; live cards are never mixed in.
 */
export function mergeDemoLibrary({
  existing = [],
  history = [],
  active = null,
  now = Date.now(),
  enabledPlatforms = null,
} = {}) {
  const base = buildDemoData(now);
  const enabledSet = enabledPlatforms ? new Set(enabledPlatforms) : null;
  const existingDemo = (Array.isArray(existing) ? existing : []).filter((g) => g && g.demo === true);
  const existingById = new Map(existingDemo.map((g) => [g.id, g]));
  const games = [];
  const seen = new Set();

  for (const fresh of base.games) {
    if (enabledSet && !enabledSet.has(fresh.platform)) continue;
    const old = existingById.get(fresh.id);
    if (!old) {
      games.push(fresh);
      seen.add(fresh.id);
      continue;
    }
    const merged = {
      ...fresh,
      status: old.status || 'available',
      discoveredAt: old.discoveredAt || fresh.discoveredAt,
      updatedAt: old.updatedAt || fresh.updatedAt,
      actionReason: old.actionReason ?? null,
      claimError: old.claimError || '',
      claimTabId: old.claimTabId ?? null,
      claimTrigger: old.claimTrigger || null,
      claimReengageCount: Number(old.claimReengageCount) || 0,
      claimedAt: old.claimedAt,
      claimMethod: old.claimMethod,
      skippedAt: old.skippedAt,
      lastProgress: old.lastProgress || null,
    };
    if (merged.status === 'claiming' && !(active && active.demo && active.gameId === merged.id)) {
      merged.status = 'available';
      merged.actionReason = null;
      merged.claimError = '';
      merged.claimTabId = null;
      merged.claimTrigger = null;
      merged.claimReengageCount = 0;
      merged.updatedAt = now;
    }
    games.push(merged);
    seen.add(merged.id);
  }

  // Keep any remaining non-available demo cards that are not in the base list
  // (defensive for future demo packs) until they expire.
  for (const old of existingDemo) {
    if (seen.has(old.id)) continue;
    if (Number(old.expiresAt) <= now) continue;
    if (enabledSet && !enabledSet.has(old.platform)) continue;
    if (old.status === 'available' || old.status === 'claiming') continue;
    games.push(old);
    seen.add(old.id);
  }

  const historyMap = new Map();
  for (const entry of [...(Array.isArray(history) ? history : []), ...base.history]) {
    if (!entry || entry.demo !== true) continue;
    const key = entry.gameId || entry.id;
    if (!key) continue;
    if (!historyMap.has(key)) historyMap.set(key, entry);
  }

  games.sort((a, b) => Number(a.expiresAt) - Number(b.expiresAt) || String(a.id).localeCompare(String(b.id)));
  return { games, history: Array.from(historyMap.values()) };
}