import { fetchEpicCandidates } from './epic.js';
import { fetchSteamCandidates } from './steam.js';
import { fetchXboxCandidates } from './xbox.js';
import { fetchGogCandidates } from './gog.js';

export const ADAPTERS = {
  epic: fetchEpicCandidates,
  steam: fetchSteamCandidates,
  xbox: fetchXboxCandidates,
  gog: fetchGogCandidates,
};

export { applyStrictFilter, isExcludedTitle } from './filter.js';