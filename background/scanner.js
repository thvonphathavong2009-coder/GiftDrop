/**
 * GiftDrop — concurrency-locked library scanner.
 *
 * One scan can run at a time (in-memory `activeScan` lock + persisted
 * scannerState.isScanning). Adapters are fetched independently; a failure on
 * one platform never deletes cached cards from that platform. Fresh candidates
 * pass through the strict paid-temporary filter before they can enter storage.
 */

import {
  PLATFORM_IDS,
  PLATFORMS,
  DEFAULT_SCANNER_STATE,
  sanitizeSettings,
  sanitizePlatforms,
  sanitizeScannerState,
  sanitizeClaimQueue,
} from '../shared/constants.js';
import {
  getFullState,
  transaction,
  broadcast,
  clone,
} from '../shared/storage.js';
import { mergeDemoLibrary } from '../shared/demo-data.js';
import { ADAPTERS, applyStrictFilter } from './adapters/index.js';
import { friendlyError } from './adapters/common.js';

let activeScan = null;

export function isScanActive() {
  return Boolean(activeScan);
}

export function computeNextScanAt(settings, baseNow = Date.now()) {
  if (!settings || !settings.autoScan) return 0;
  const hours = Number(settings.scanIntervalHours) || 6;
  return baseNow + hours * 60 * 60 * 1000;
}

export function historyGameIds(history) {
  const ids = new Set();
  for (const entry of Array.isArray(history) ? history : []) {
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.gameId === 'string' && entry.gameId) ids.add(entry.gameId);
    else if (typeof entry.id === 'string' && entry.id) ids.add(entry.id);
  }
  return ids;
}

function resetOrphanClaiming(game, active, now) {
  const copy = { ...game };
  if (copy.status !== 'claiming') return copy;
  if (active && active.gameId === copy.id) return copy;
  return {
    ...copy,
    status: 'available',
    actionReason: null,
    claimError: '',
    claimTabId: null,
    claimTrigger: null,
    claimReengageCount: 0,
    updatedAt: now,
  };
}

/**
 * Merge live adapter output with the existing cache.
 *
 * - Enabled + successful adapter: drop stale `available` cards and replace with
 *   freshly filtered cards; preserve claiming/claimed/skipped/action_required
 *   cards until they expire (so history cannot hide a claimed card that is
 *   still meant to be visible).
 * - Failed adapter: keep every cached card for that platform (minus expired /
 *   orphaned claiming) so an outage never wipes the user's library.
 * - Disabled platform: keep cached cards untouched but hidden by the dashboard.
 */
export function mergeLiveLibrary({
  existing = [],
  freshByPlatform = {},
  succeeded = new Set(),
  failed = new Set(),
  enabled = PLATFORM_IDS,
  active = null,
  now = Date.now(),
} = {}) {
  const enabledSet = new Set(enabled);
  const result = [];
  const seen = new Set();
  const liveExisting = (Array.isArray(existing) ? existing : []).filter((g) => g && g.demo !== true);

  for (const platform of PLATFORM_IDS) {
    const existingForPlatform = liveExisting.filter((g) => g.platform === platform);
    const isEnabled = enabledSet.has(platform);
    const useFresh = isEnabled && succeeded.has(platform) && !failed.has(platform);

    if (!useFresh) {
      for (const raw of existingForPlatform) {
        if (!(Number(raw.expiresAt) > now)) continue;
        if (seen.has(raw.id)) continue;
        const game = isEnabled ? resetOrphanClaiming(raw, active, now) : { ...raw };
        if (!isEnabled && game.status === 'claiming' && !(active && active.gameId === game.id)) {
          // Keep disabled-platform cache dormant; release any orphan claiming state.
          game.status = 'available';
          game.actionReason = null;
          game.claimError = '';
          game.claimTabId = null;
          game.claimTrigger = null;
          game.claimReengageCount = 0;
        }
        result.push(game);
        seen.add(game.id);
      }
      continue;
    }

    // Preserve non-available states first. They are never replaced by fresh
    // candidates, even if the same ID would otherwise be filtered out.
    for (const raw of existingForPlatform) {
      if (!(Number(raw.expiresAt) > now)) continue;
      if (seen.has(raw.id)) continue;
      if (raw.status === 'available') continue;
      if (raw.status === 'claiming') {
        if (active && active.gameId === raw.id) {
          result.push({ ...raw });
          seen.add(raw.id);
        } else {
          result.push(resetOrphanClaiming(raw, active, now));
          seen.add(raw.id);
        }
        continue;
      }
      // claimed / skipped / action_required are sticky for their lifetime.
      result.push({ ...raw });
      seen.add(raw.id);
    }

    for (const candidate of Array.isArray(freshByPlatform[platform]) ? freshByPlatform[platform] : []) {
      if (!candidate || seen.has(candidate.id)) continue;
      if (!(Number(candidate.expiresAt) > now)) continue;
      result.push({ ...candidate, demo: false });
      seen.add(candidate.id);
    }
  }

  // Any unexpected platform values in cache are dropped.
  result.sort((a, b) => Number(a.expiresAt) - Number(b.expiresAt) || String(a.id).localeCompare(String(b.id)));
  return result;
}

function emptyPlatformResult() {
  const platforms = {};
  for (const id of PLATFORM_IDS) {
    platforms[id] = { status: 'disabled', rawCandidates: 0, accepted: 0, warnings: [], error: '' };
  }
  return platforms;
}

async function performScan(trigger, platformIds = null) {
  const startedAt = Date.now();
  const initialState = await getFullState();
  const mode = initialState.settings.demoMode ? 'demo' : 'live';
  const enabled = PLATFORM_IDS.filter((id) => initialState.platforms[id].enabled);
  const targetIds = platformIds && platformIds.length
    ? enabled.filter((id) => platformIds.includes(id))
    : enabled;

  // Mark the lock in storage immediately so every dashboard reflects scanning.
  await transaction((data) => {
    const state = sanitizeScannerState(data.scannerState);
    return {
      scannerState: {
        ...state,
        isScanning: true,
        scanStartedAt: startedAt,
        errors: [],
        demoMode: initialState.settings.demoMode,
        lastScanStatus: state.lastScanStatus === 'idle' ? 'idle' : state.lastScanStatus,
      },
    };
  });
  broadcast('scan_started', { trigger, startedAt, mode });

  try {
    if (mode === 'demo') {
      // A short delay makes the scanner state visible (and testable) without
      // pretending sample data comes from the network.
      await new Promise((resolve) => setTimeout(resolve, 700));
      const finishedAt = Date.now();
      let acceptedCount = 0;
      const summary = { mode: 'demo', trigger, added: 0, available: 0, platforms: {} };
      await transaction((data) => {
        const settings = sanitizeSettings(data.settings);
        const platforms = sanitizePlatforms(data.platforms);
        const active = sanitizeClaimQueue(data.claimQueue).active;
        const demoEnabled = PLATFORM_IDS.filter((id) => platforms[id].enabled);
        const merged = mergeDemoLibrary({
          existing: data.games || [],
          history: data.history || [],
          active,
          now: finishedAt,
          enabledPlatforms: demoEnabled,
        });
        const beforeIds = new Set((data.games || []).filter((g) => g && g.demo).map((g) => g.id));
        acceptedCount = merged.games.filter((g) => g.status === 'available').length;
        summary.available = acceptedCount;
        summary.added = merged.games.filter((g) => !beforeIds.has(g.id)).length;
        for (const id of PLATFORM_IDS) {
          const count = merged.games.filter((g) => g.platform === id && g.status === 'available').length;
          summary.platforms[id] = { status: demoEnabled.includes(id) ? 'ok' : 'disabled', accepted: count, found: count };
        }
        // Keep demoMode authoritative from the latest settings. Mode switches
        // are blocked while a scan is active, so this always matches `mode`.
        const nextScanAt = computeNextScanAt(settings, finishedAt);
        return {
          games: merged.games,
          history: merged.history,
          scannerState: {
            isScanning: false,
            scanStartedAt: startedAt,
            lastScanAt: finishedAt,
            nextScanAt,
            lastScanStatus: 'success',
            lastScanSummary: summary,
            errors: [],
            demoMode: settings.demoMode,
          },
        };
      });
      broadcast('scan_finished', { trigger, status: 'success', mode: 'demo', summary });
      return { ok: true, status: 'success', mode: 'demo', errors: [], summary };
    }

    // LIVE MODE -----------------------------------------------------------
    const platformResults = emptyPlatformResult();
    const succeeded = new Set();
    const failed = new Set();
    const errors = [];
    const freshByPlatform = {};
    const settled = await Promise.allSettled(
      targetIds.map(async (platform) => {
        const adapter = ADAPTERS[platform];
        if (typeof adapter !== 'function') throw new Error('Adapter unavailable');
        const result = await adapter({
          includeDlc: initialState.settings.includeDlc,
          now: startedAt,
        });
        return { platform, result };
      }),
    );

    const historyIds = historyGameIds(initialState.history);
    let index = 0;
    for (const platform of targetIds) {
      const settlement = settled[index];
      index += 1;
      const info = platformResults[platform];
      if (settlement.status === 'rejected') {
        failed.add(platform);
        info.status = 'error';
        info.error = friendlyError(settlement.reason);
        errors.push({ platform, message: info.error, at: Date.now() });
        continue;
      }
      const { result } = settlement.value;
      const rawCandidates = Array.isArray(result?.candidates) ? result.candidates : [];
      const accepted = applyStrictFilter(rawCandidates, {
        includeDlc: initialState.settings.includeDlc,
        now: startedAt,
        historyIds,
        enabledPlatforms: [platform],
      });
      freshByPlatform[platform] = accepted;
      succeeded.add(platform);
      info.status = 'ok';
      info.rawCandidates = rawCandidates.length;
      info.accepted = accepted.length;
      info.found = accepted.length;
      info.source = result?.source || 'feed';
      info.warnings = Array.isArray(result?.warnings) ? result.warnings.slice(0, 4) : [];
    }

    // Adapters that were not targeted (disabled or filtered out) are not
    // treated as failed; the merge step keeps them as dormant cache.
    const finishedAt = Date.now();
    let added = 0;
    let available = 0;
    let finalStatus = 'success';
    let summary = null;

    await transaction((data) => {
      const settings = sanitizeSettings(data.settings);
      const platforms = sanitizePlatforms(data.platforms);
      const queue = sanitizeClaimQueue(data.claimQueue);
      const liveEnabled = PLATFORM_IDS.filter((id) => platforms[id].enabled);
      // If a disabled platform was in targetIds (should not happen), its cache
      // simply follows the non-fresh merge rules.
      const effectiveSucceeded = new Set(Array.from(succeeded).filter((id) => liveEnabled.includes(id)));
      const effectiveFailed = new Set(Array.from(failed).filter((id) => liveEnabled.includes(id)));
      const merged = mergeLiveLibrary({
        existing: data.games || [],
        freshByPlatform,
        succeeded: effectiveSucceeded,
        failed: effectiveFailed,
        enabled: liveEnabled,
        active: queue.active,
        now: finishedAt,
      });
      const previousAvailableIds = new Set(
        (data.games || []).filter((g) => g && g.demo !== true && g.status === 'available').map((g) => g.id),
      );
      available = merged.filter((g) => g.status === 'available').length;
      added = merged.filter((g) => g.status === 'available' && !previousAvailableIds.has(g.id)).length;

      const relevantErrors = errors.filter((e) => liveEnabled.includes(e.platform));
      const attempted = targetIds.filter((id) => liveEnabled.includes(id));
      if (relevantErrors.length === 0) finalStatus = 'success';
      else if (attempted.length > 0 && relevantErrors.length >= attempted.length) finalStatus = 'error';
      else finalStatus = 'partial';

      const platformsSummary = {};
      for (const id of PLATFORM_IDS) {
        if (!liveEnabled.includes(id)) {
          platformsSummary[id] = { status: 'disabled', accepted: 0, found: 0 };
        } else if (!targetIds.includes(id)) {
          platformsSummary[id] = { status: 'skipped', accepted: infoSafe(platformResults[id]).accepted || 0, found: 0 };
        } else {
          const p = platformResults[id];
          platformsSummary[id] = {
            status: p.status,
            accepted: p.accepted || 0,
            found: p.accepted || 0,
            rawCandidates: p.rawCandidates || 0,
            source: p.source || '',
            error: p.error || '',
            warnings: p.warnings || [],
          };
        }
      }
      summary = {
        mode: 'live',
        trigger,
        added,
        available,
        attempted: attempted.length,
        platforms: platformsSummary,
      };
      const nextScanAt = computeNextScanAt(settings, finishedAt);
      return {
        games: merged,
        history: Array.isArray(data.history) ? data.history.filter((h) => h && h.demo !== true) : [],
        scannerState: {
          isScanning: false,
          scanStartedAt: startedAt,
          lastScanAt: finishedAt,
          nextScanAt,
          lastScanStatus: finalStatus,
          lastScanSummary: summary,
          errors: relevantErrors,
          demoMode: settings.demoMode,
        },
      };
    });

    broadcast('scan_finished', { trigger, status: finalStatus, mode: 'live', summary, errors });
    return { ok: true, status: finalStatus, mode: 'live', errors, summary };
  } catch (error) {
    // Unexpected scanner failure: keep cached games, clear the lock, surface a
    // short error in the sidebar.
    const finishedAt = Date.now();
    const message = friendlyError(error);
    let state = null;
    try {
      await transaction((data) => {
        const previous = sanitizeScannerState(data.scannerState);
        const settings = sanitizeSettings(data.settings);
        state = {
          ...previous,
          isScanning: false,
          scanStartedAt: startedAt,
          lastScanAt: finishedAt,
          nextScanAt: computeNextScanAt(settings, finishedAt),
          lastScanStatus: 'error',
          lastScanSummary: { mode, trigger, added: 0, available: 0, platforms: {}, fatal: true },
          errors: [{ platform: 'scanner', message, at: finishedAt }],
          demoMode: settings.demoMode,
        };
        return { scannerState: state };
      });
    } catch {
      // Best effort only.
    }
    broadcast('scan_finished', { trigger, status: 'error', mode, errors: [{ platform: 'scanner', message }] });
    return {
      ok: false,
      status: 'error',
      mode,
      errors: [{ platform: 'scanner', message, at: finishedAt }],
      summary: state?.lastScanSummary || null,
    };
  }
}

function infoSafe(value) {
  return value && typeof value === 'object' ? value : {};
}

/**
 * Run a scan. Concurrent callers are rejected with `scan_in_progress` rather
 * than starting a second fetch or corrupting the lock.
 */
export async function scanNow({ trigger = 'manual', platformIds = null } = {}) {
  if (activeScan) {
    return {
      ok: false,
      code: 'scan_in_progress',
      status: 'scanning',
      message: 'A scan is already running.',
      scannerState: await getFullState().then((s) => s.scannerState),
    };
  }
  const run = performScan(trigger, platformIds);
  activeScan = run;
  try {
    return await run;
  } finally {
    if (activeScan === run) activeScan = null;
  }
}

/**
 * Called when the service worker starts. If a previous worker died mid-scan,
 * the persisted `isScanning` flag would otherwise stay true forever. The
 * in-memory lock is the source of truth for the current worker.
 */
export async function reconcileScannerState() {
  if (activeScan) return;
  await transaction((data) => {
    const state = sanitizeScannerState(data.scannerState);
    if (!state.isScanning) return {};
    return {
      scannerState: {
        ...state,
        isScanning: false,
        lastScanStatus: state.lastScanStatus === 'idle' ? 'idle' : state.lastScanStatus,
        errors: state.errors.length
          ? state.errors
          : [{ platform: 'scanner', message: 'The previous scan was interrupted.', at: Date.now() }],
      },
    };
  });
}

export { DEFAULT_SCANNER_STATE };