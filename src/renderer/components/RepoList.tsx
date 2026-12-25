import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CapabilityTag, FormatTag, RepoKind, RepoTag, SpecialtyTag } from '../../core/types';
import type { MissingAssetsTarget, RepoSummaryDTO } from '../../shared/api';
import { CAPABILITY_TAGS, FORMAT_TAGS, SPECIALTY_TAGS, TAG_LABEL, tagTier, type TagTier } from '../../shared/tags';
import { hubMissingText, scanErrorText } from '../lib/deletion-block';
import { formatBytes } from '../lib/format';
import { useLibrary } from '../lib/queries';
import { filterSortRepos, KIND_ORDER, type SortKey } from '../lib/repo-filter';
import { SEARCH_TEST_ID, SHORTCUT_EVENT } from '../lib/use-shortcuts';
import { useUpdateCheck } from '../lib/use-update-check';
import type { ShortcutAction } from '../lib/shortcuts';
import { cn } from '../lib/utils';
import { RepoMenu } from './RepoMenu';
import { UpdateCheckBar } from './UpdateCheckBar';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export const ROW_HEIGHT = 52;
const OVERSCAN = 8;
/** jsdom / initial-layout fallback: used only while the scroller's measured height is 0 (jsdom never has layout), so the first paint is not empty. */
const FALLBACK_RECT = { width: 340, height: 680 };
const KIND_LABEL: Record<RepoKind, string> = {
  gguf: 'GGUF', diffusers: 'Diffusers', transformers: 'Transformers', adapter: 'Adapter', 'single-file': 'Single file', diffusion: 'Diffusion',
  component: 'Component', dataset: 'Dataset', space: 'Space', unknown: 'Unknown',
};
const SORT_LABEL: Record<SortKey, string> = { size: 'Size', name: 'Name', modified: 'Last modified', kind: 'Kind' };

const badgeTone = (r: RepoSummaryDTO) => (r.kinds[0] === 'gguf' ? 'gguf' : r.kinds[0] === 'diffusers' || r.kinds[0] === 'diffusion' ? 'diffusers' : r.kinds[0] === 'transformers' ? 'safetensors' : 'neutral');
const repos0Type = (repos: RepoSummaryDTO[], id: string | null): string | null => repos.find((r) => r.repoId === id)?.type ?? null;
const rowKey = (r: RepoSummaryDTO) => `${r.type}:${r.repoId}`;

/** Up to 3 highest-signal tags for a repo row: skips redundant `text` when another capability, specialty or format tag is present. */
function rowTags(tags: readonly RepoTag[]): RepoTag[] {
  const nonText = tags.filter((t) => t !== 'text');
  return nonText.length > 0 ? nonText.slice(0, 3) : tags.slice(0, 1);
}

export interface RepoListProps {
  activeRepoId: string | null;
  onActivate(repoId: string): void;
  /** Opens the Recently Deleted view. */
  onOpenHeld?(): void;
  heldActive?: boolean;
  /** Right-click → "Open in Download tab": called with the text to look up on the Hub. */
  onOpenInDownload?(hubInput: string): void;
  /** Opens the preview dialog to pull missing model cards and assets for the listed repos. */
  onPullMissingAssets?(targets: MissingAssetsTarget[]): void;
}

const CHIP_ACTIVE: Record<'default' | TagTier, string> = {
  default: 'border-primary bg-primary/25 text-foreground',
  capability: 'border-sky-500/70 bg-sky-500/20 text-foreground',
  specialty: 'border-violet-500/70 bg-violet-500/20 text-foreground',
  format: 'border-teal-500/70 bg-teal-500/20 text-foreground',
};

function Chip({ on, onClick, tone = 'default', children }: { on: boolean; onClick(): void; tone?: 'default' | TagTier; children: string }) {
  return (
    <button
      type="button" aria-pressed={on} onClick={onClick}
      className={cn(
        'cursor-pointer rounded-full border px-2 py-px text-[11px]',
        on ? CHIP_ACTIVE[tone] : 'border-border text-muted-foreground hover:bg-accent',
      )}
    >
      {children}
    </button>
  );
}

function FilterTier({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="space-y-1">
      <div className="text-[10px] font-medium tracking-wide text-muted-foreground/80 uppercase">{label}</div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

export function RepoList({ activeRepoId, onActivate, onOpenHeld, heldActive = false, onOpenInDownload, onPullMissingAssets }: RepoListProps) {
  const library = useLibrary();
  const lib = library.data;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('size');
  const [kinds, setKinds] = useState<RepoKind[]>([]);
  const [formats, setFormats] = useState<FormatTag[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilityTag[]>([]);
  const [specialties, setSpecialties] = useState<SpecialtyTag[]>([]);
  const [lmstudio, setLm] = useState(false);
  const [ollama, setOllama] = useState(false);
  const [partial, setPartial] = useState(false);
  const [orphaned, setOrphaned] = useState(false);
  const [missingCard, setMissingCard] = useState(false);
  const [updatesOnly, setUpdatesOnly] = useState(false);
  const check = useUpdateCheck();
  /** `type:repoId` → how many of its files have a newer version on the Hub. */
  const updates = useMemo(
    () => new Map((check.data?.results ?? []).filter((u) => u.status === 'update').map((u) => [`${u.type}:${u.repoId}`, u.updateFiles])),
    [check.data],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  // Two repos can share an id: remember which row was clicked so only that one highlights.
  const [clicked, setClicked] = useState<{ type: string; repoId: string } | null>(null);
  const activeType = clicked !== null && clicked.repoId === activeRepoId
    ? clicked.type : repos0Type(lib?.repos ?? [], activeRepoId);
  const isActive = (r: RepoSummaryDTO) => !heldActive && r.repoId === activeRepoId && r.type === activeType;

  const repos = useMemo(
    () => filterSortRepos(
      (lib?.repos ?? []).filter((r) => !updatesOnly || updates.has(rowKey(r))),
      { query, sort, kinds, formats, capabilities, specialties, lmstudio, ollama, partial, orphaned, missingCard },
    ),
    [lib, query, sort, kinds, formats, capabilities, specialties, lmstudio, ollama, partial, orphaned, missingCard, updatesOnly, updates],
  );
  const presentKinds = useMemo(() => {
    const seen = new Set<RepoKind>((lib?.repos ?? []).flatMap((r) => r.kinds));
    return KIND_ORDER.filter((k) => seen.has(k));
  }, [lib]);
  const presentTags = useMemo(() => new Set<RepoTag>((lib?.repos ?? []).flatMap((r) => r.tags)), [lib]);
  const presentFormats = useMemo(() => FORMAT_TAGS.filter((t) => presentTags.has(t)), [presentTags]);
  const presentCapabilities = useMemo(() => CAPABILITY_TAGS.filter((t) => presentTags.has(t)), [presentTags]);
  const presentSpecialties = useMemo(() => SPECIALTY_TAGS.filter((t) => presentTags.has(t)), [presentTags]);

  const hasActiveFilter = query.trim() !== '' || kinds.length > 0 || formats.length > 0 || capabilities.length > 0
    || specialties.length > 0 || lmstudio || ollama || partial || orphaned || missingCard || updatesOnly;
  const clearFilters = () => {
    setQuery('');
    setKinds([]);
    setFormats([]);
    setCapabilities([]);
    setSpecialties([]);
    setLm(false);
    setOllama(false);
    setPartial(false);
    setOrphaned(false);
    setMissingCard(false);
    setUpdatesOnly(false);
  };

  const virtualizer = useVirtualizer({
    count: repos.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW_HEIGHT, overscan: OVERSCAN,
    initialRect: FALLBACK_RECT,
    observeElementRect: (inst, cb) => observeElementRect(inst, (r) => cb(r.height === 0 ? FALLBACK_RECT : r)), getItemKey: (i) => (repos[i] ? rowKey(repos[i]) : i),
  });

  // Up/Down move the active repo through the filtered list (the window shortcut handler dispatches the event).
  const stepRef = useRef<(d: 1 | -1) => void>(() => undefined);
  stepRef.current = (d) => {
    if (repos.length === 0) return;
    const cur = repos.findIndex((r) => r.repoId === activeRepoId);
    const next = Math.min(repos.length - 1, Math.max(0, cur === -1 ? 0 : cur + d));
    const target = repos[next];
    if (target === undefined) return;
    virtualizer.scrollToIndex(next);
    onActivate(target.repoId);
  };
  useEffect(() => {
    const onShortcut = (e: Event) => {
      const a = (e as CustomEvent<ShortcutAction>).detail;
      if (a === 'next-repo') stepRef.current(1);
      else if (a === 'prev-repo') stepRef.current(-1);
    };
    window.addEventListener(SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(SHORTCUT_EVENT, onShortcut);
  }, []);

  const toggleKind = (k: RepoKind) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const toggleFormat = (t: FormatTag) => setFormats((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const toggleCapability = (t: CapabilityTag) => setCapabilities((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const toggleSpecialty = (t: SpecialtyTag) => setSpecialties((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const problem = lib === undefined ? null : !lib.hubPresent ? 'missing' : lib.scanError !== null ? 'unreadable' : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative m-2.5 mb-1.5">
        <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          data-testid={SEARCH_TEST_ID} className="pl-8" aria-label="Search repos" value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={lib === undefined ? 'Search repos…' : `Search ${lib.repos.length} repos…`}
        />
      </div>
      <div className="mx-2.5 mb-1.5 flex items-center gap-1.5">
        <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
          <SelectTrigger aria-label="Sort" className="h-6 flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <SelectItem key={k} value={k}>{SORT_LABEL[k]}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasActiveFilter && (
          <button
            type="button" onClick={clearFilters} aria-label="Clear filters"
            className="cursor-pointer rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            Clear
          </button>
        )}
      </div>
      <div className="mx-2.5 mb-2 max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
        {(presentKinds.length > 0 || presentFormats.length > 0) && (
          <FilterTier label="Format" testId="filter-tier-format">
            {presentKinds.map((k) => <Chip key={k} on={kinds.includes(k)} onClick={() => toggleKind(k)}>{KIND_LABEL[k]}</Chip>)}
            {presentFormats.map((t) => <Chip key={t} tone="format" on={formats.includes(t)} onClick={() => toggleFormat(t)}>{TAG_LABEL[t]}</Chip>)}
          </FilterTier>
        )}
        {presentCapabilities.length > 0 && (
          <FilterTier label="Capability" testId="filter-tier-capability">
            {presentCapabilities.map((t) => <Chip key={t} tone="capability" on={capabilities.includes(t)} onClick={() => toggleCapability(t)}>{TAG_LABEL[t]}</Chip>)}
          </FilterTier>
        )}
        {presentSpecialties.length > 0 && (
          <FilterTier label="Specialty" testId="filter-tier-specialty">
            {presentSpecialties.map((t) => <Chip key={t} tone="specialty" on={specialties.includes(t)} onClick={() => toggleSpecialty(t)}>{TAG_LABEL[t]}</Chip>)}
          </FilterTier>
        )}
        <FilterTier label="Status" testId="filter-tier-status">
          <Chip on={lmstudio} onClick={() => setLm((v) => !v)}>LM Studio</Chip>
          <Chip on={ollama} onClick={() => setOllama((v) => !v)}>Ollama</Chip>
          <Chip on={partial} onClick={() => setPartial((v) => !v)}>Partial downloads</Chip>
          <Chip on={orphaned} onClick={() => setOrphaned((v) => !v)}>Orphaned blobs</Chip>
          <Chip on={missingCard} onClick={() => setMissingCard((v) => !v)}>No model card</Chip>
          <Chip on={updatesOnly} onClick={() => setUpdatesOnly((v) => !v)}>Updates</Chip>
        </FilterTier>
      </div>
      <UpdateCheckBar check={check} />
      {missingCard && (
        <div data-testid="missing-cards-bar" className="mx-2.5 mb-2 space-y-1 rounded-md border border-border bg-secondary/40 px-2.5 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate">{`${repos.length} ${repos.length === 1 ? 'repo' : 'repos'} missing a model card`}</span>
            {onPullMissingAssets !== undefined && (
              <Button
                size="sm"
                disabled={repos.length === 0 || check.data?.disabledReason != null}
                onClick={() => onPullMissingAssets(repos.map((r) => ({ repoId: r.repoId, type: r.type })))}
              >
                Pull cards &amp; assets…
              </Button>
            )}
          </div>
          {check.data?.disabledReason != null && <p className="text-warning">{check.data.disabledReason}</p>}
        </div>
      )}

      {problem !== null && lib !== undefined ? (
        <div role={problem === 'unreadable' ? 'alert' : undefined} data-testid="hub-problem" className="mx-2.5 flex-1 space-y-1 text-[13px] text-warning">
          {problem === 'missing' ? (
            <>
              <p>{hubMissingText(lib.hubRoot)}</p>
              {lib.scanError !== null && <p className="text-xs text-muted-foreground">{lib.scanError}</p>}
            </>
          ) : (
            <p>{scanErrorText(lib.scanError ?? '')}</p>
          )}
        </div>
      ) : (
        <div ref={scrollRef} data-testid="repo-scroll" className="min-h-0 flex-1 overflow-y-auto">
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => {
              const r = repos[v.index];
              if (r === undefined) return null;
              return (
                <RepoMenu key={v.key} repoId={r.repoId} type={r.type} onOpenInDownload={onOpenInDownload}>
                  <button
                    type="button" data-testid="repo-row" data-repo-id={r.repoId} data-index={v.index}
                    aria-current={isActive(r) ? 'true' : undefined}
                    onClick={() => { setClicked({ type: r.type, repoId: r.repoId }); onActivate(r.repoId); }}
                    className={cn(
                      'absolute top-0 left-0 flex w-full cursor-pointer flex-col justify-center gap-0.5 border-b border-border/60 px-3 text-left hover:bg-accent/50',
                      isActive(r) && 'bg-accent',
                    )}
                    style={{ height: ROW_HEIGHT, transform: `translateY(${v.start}px)` }}
                  >
                    <span className="truncate text-[13px] text-foreground">{r.repoId}</span>
                    <span className="flex items-center gap-1 overflow-hidden">
                      <Badge tone={badgeTone(r)}>{r.badge}</Badge>
                      {rowTags(r.tags).map((t) => <Badge key={t} tone={tagTier(t)}>{TAG_LABEL[t]}</Badge>)}
                      {r.usage.lmstudio > 0 && <Badge>LM Studio</Badge>}
                      {r.usage.ollama > 0 && <Badge>Ollama</Badge>}
                      {r.partialDownloads > 0 && <Badge tone="warning">partial</Badge>}
                      {r.orphanBlobs > 0 && (
                        <Badge tone="warning" title={`${r.orphanBlobs} unlinked ${r.orphanBlobs === 1 ? 'blob' : 'blobs'}`}>orphaned</Badge>
                      )}
                      {updates.has(rowKey(r)) && (
                        <Badge data-testid="update-badge" tone="warning" title={`${updates.get(rowKey(r))} ${updates.get(rowKey(r)) === 1 ? 'file has' : 'files have'} a newer version on the Hub`}>update</Badge>
                      )}
                      {r.ambiguous && <Badge tone="danger" title="Another repo of a different type has this id">shared id</Badge>}
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatBytes(r.apparentBytes)}</span>
                    </span>
                  </button>
                </RepoMenu>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button" data-testid="nav-recently-deleted" onClick={onOpenHeld} aria-current={heldActive ? 'true' : undefined}
        className={cn('cursor-pointer border-t border-border px-3 py-2.5 text-left text-[13px] text-muted-foreground hover:bg-accent/50', heldActive && 'bg-accent text-foreground')}
      >
        Recently Deleted ({formatBytes(lib?.heldBytes ?? 0)})
      </button>
    </div>
  );
}
