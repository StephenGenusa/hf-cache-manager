import type { RepoSummaryDTO } from '../../shared/api';
import type { CapabilityTag, FormatTag, RepoKind, SpecialtyTag } from '../../core/types';

export type SortKey = 'size' | 'name' | 'modified' | 'kind';
export interface FilterOptions {
  query: string;
  sort: SortKey;
  kinds: RepoKind[];
  formats?: FormatTag[];
  capabilities?: CapabilityTag[];
  specialties?: SpecialtyTag[];
  lmstudio: boolean;
  ollama: boolean;
  partial: boolean;
  orphaned: boolean;
  missingCard?: boolean;
}

/** The order of the `RepoKind` union, used by the "kind" sort. */
export const KIND_ORDER: readonly RepoKind[] = [
  'gguf', 'diffusers', 'transformers', 'adapter', 'single-file', 'diffusion', 'component', 'dataset', 'space', 'unknown',
];

const kindRank = (r: RepoSummaryDTO): number => {
  const k = r.kinds[0];
  const i = k === undefined ? -1 : KIND_ORDER.indexOf(k);
  return i === -1 ? KIND_ORDER.length : i;
};

/**
 * Filters (OR within each tier, AND across tiers and status flags) then sorts a copy.
 * Format tier unions `kinds` and Tier-3 `formats`. Ties always break by repo id so the order is stable.
 */
export function filterSortRepos(repos: RepoSummaryDTO[], o: FilterOptions): RepoSummaryDTO[] {
  const q = o.query.trim().toLowerCase();
  const formats = o.formats ?? [];
  const capabilities = o.capabilities ?? [];
  const specialties = o.specialties ?? [];
  const hasFormatFilter = o.kinds.length > 0 || formats.length > 0;
  const kept = repos.filter((r) =>
    (q === '' || r.repoId.toLowerCase().includes(q))
    && (!hasFormatFilter || r.kinds.some((k) => o.kinds.includes(k)) || r.tags.some((t) => formats.includes(t as FormatTag)))
    && (capabilities.length === 0 || r.tags.some((t) => capabilities.includes(t as CapabilityTag)))
    && (specialties.length === 0 || r.tags.some((t) => specialties.includes(t as SpecialtyTag)))
    && (!o.lmstudio || r.usage.lmstudio > 0)
    && (!o.ollama || r.usage.ollama > 0)
    && (!o.partial || r.partialDownloads > 0)
    && (!o.orphaned || r.orphanBlobs > 0)
    && (o.missingCard !== true || !r.hasModelCard));
  const byId = (a: RepoSummaryDTO, b: RepoSummaryDTO) => a.repoId.toLowerCase().localeCompare(b.repoId.toLowerCase());
  const cmp: Record<SortKey, (a: RepoSummaryDTO, b: RepoSummaryDTO) => number> = {
    size: (a, b) => b.apparentBytes - a.apparentBytes,
    name: byId,
    modified: (a, b) => b.lastModifiedMs - a.lastModifiedMs,
    kind: (a, b) => kindRank(a) - kindRank(b) || b.apparentBytes - a.apparentBytes,
  };
  return kept.sort((a, b) => cmp[o.sort](a, b) || byId(a, b));
}
