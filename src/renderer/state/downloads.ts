import { create } from 'zustand';
import type { DownloadFileDTO, DownloadGroupDTO, DownloadItemDTO, DownloadProgressDTO, HubLookupDTO } from '../../shared/api';

/** The queue as main last listed it, plus the newest progress per item+path. */
interface DownloadsStore {
  items: DownloadItemDTO[];
  live: Record<string, DownloadProgressDTO>;
  disabledReason: string | null;
  setItems(items: DownloadItemDTO[], disabledReason: string | null): void;
  applyProgress(batch: DownloadProgressDTO[]): void;
}

export const progressKey = (id: string, path: string): string => `${id}\n${path}`;

export const useDownloads = create<DownloadsStore>()((set) => ({
  items: [],
  live: {},
  disabledReason: null,
  setItems(items, disabledReason) {
    // A fresh listing is authoritative for state transitions; keep a live entry only for newer byte/speed progress in the same state.
    set((s) => {
      const keep: Record<string, DownloadProgressDTO> = {};
      for (const i of items) {
        for (const f of i.files) {
          const k = progressKey(i.id, f.path);
          const prev = s.live[k];
          if (prev !== undefined && prev.state === f.state && prev.bytes >= f.bytes) keep[k] = prev;
        }
      }
      return { items, live: keep, disabledReason };
    });
  },
  applyProgress(batch) {
    set((s) => {
      const live = { ...s.live };
      for (const p of batch) live[progressKey(p.id, p.path)] = p;
      return { live };
    });
  },
}));

/** One file as shown: the newest progress event over the listed state. */
export interface ShownFile { path: string; size: number; state: DownloadItemDTO['files'][number]['state']; bytes: number; error: string | null; bytesPerSec: number }

export function shownFile(file: DownloadItemDTO['files'][number], p: DownloadProgressDTO | undefined): ShownFile {
  return p === undefined ? { ...file, bytesPerSec: 0 } : { path: file.path, size: p.size, state: p.state, bytes: p.bytes, error: p.error, bytesPerSec: p.bytesPerSec };
}

export function shownFiles(item: DownloadItemDTO, live: Record<string, DownloadProgressDTO>): ShownFile[] {
  return item.files.map((f) => shownFile(f, live[progressKey(item.id, f.path)]));
}

/**
 * State-only signature for one queue item: stays identical across byte/speed ticks and changes only when a file's
 * state changes, so ItemBlock controls do not re-render 4 times a second during active downloads.
 */
export function itemStateSignature(item: DownloadItemDTO, live: Record<string, DownloadProgressDTO>): string {
  return item.files.map((f) => live[progressKey(item.id, f.path)]?.state ?? f.state).join('\0');
}

/**
 * Compact signature of only the queue facts `withQueue` reads for `lookup` (whether each matching file is done or
 * unfinished). Stable across byte/speed progress ticks so DownloadMode does not re-render behind the drawer.
 */
export function lookupQueueSignature(lookup: HubLookupDTO | null, items: DownloadItemDTO[], live: Record<string, DownloadProgressDTO>): string {
  if (lookup === null) return '';
  const parts: string[] = [];
  for (const i of items) {
    if (i.repoId !== lookup.repoId || i.type !== lookup.type || i.commit !== lookup.commit) continue;
    for (const f of i.files) {
      const state = live[progressKey(i.id, f.path)]?.state ?? f.state;
      parts.push(`${f.path}\0${state === 'done' ? '1' : '0'}`);
    }
  }
  return parts.join('\n');
}

/** Files not yet done, across the queue (the top-bar badge). */
export function unfinishedCount(items: DownloadItemDTO[], live: Record<string, DownloadProgressDTO>): number {
  return items.reduce((n, i) => n + shownFiles(i, live).filter((f) => f.state !== 'done').length, 0);
}

/** A looked-up file as shown: its cache state, or `queued` while an unfinished download of this commit is getting it. */
export type LookupFileState = DownloadFileDTO['state'] | 'queued';
export interface ShownGroup extends Omit<DownloadGroupDTO, 'files'> {
  files: Array<Omit<DownloadFileDTO, 'state'> & { state: LookupFileState }>;
  /** Selectable and something is left to download (not everything is cached or queued). */
  tickable: boolean;
}

/**
 * The queue laid over a look-up, which is a snapshot taken when it was made: a file a download of the same repo and
 * commit has finished counts as cached, one it has not finished as queued. Requires counts only what is left to download.
 */
export function withQueue(lookup: HubLookupDTO, items: DownloadItemDTO[], live: Record<string, DownloadProgressDTO>): ShownGroup[] {
  const queued = new Map<string, LookupFileState>();
  for (const i of items) {
    if (i.repoId !== lookup.repoId || i.type !== lookup.type || i.commit !== lookup.commit) continue;
    for (const f of shownFiles(i, live)) if (queued.get(f.path) !== 'queued') queued.set(f.path, f.state === 'done' ? 'cached' : 'queued');
  }
  return lookup.groups.map((g) => {
    const files = g.files.map((f) => {
      const q = queued.get(f.path);
      return q === undefined || f.state === 'cached' ? f : { ...f, state: q, have: q === 'cached' ? f.size : f.have };
    });
    const left = files.filter((f) => f.state !== 'cached' && f.state !== 'queued');
    const requiresBytes = left.reduce((n, f) => n + (f.state === 'partial' ? Math.max(0, f.size - f.have) : f.size), 0);
    return { ...g, files, requiresBytes, tickable: g.selectable && left.length > 0 };
  });
}
