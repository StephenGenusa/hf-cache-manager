import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MissingAssetsPreviewDTO, MissingAssetsTarget } from '../../shared/api';
import { useApi } from '../lib/api';
import { formatBytes } from '../lib/format';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { toast } from './ui/toast';

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export interface MissingAssetsDialogProps {
  /** Cached repos to inspect on the Hub; null keeps the dialog closed. */
  targets: MissingAssetsTarget[] | null;
  onClose(): void;
  /** Downloads were queued (the caller opens the Downloads panel). */
  onStarted(): void;
}

/**
 * Preview and pull missing model cards (`README*`) and optional media assets for one or more cached repos.
 * Files are fetched at each repo's already-cached commit so existing weights are never re-hashed or moved.
 */
export function MissingAssetsDialog({ targets, onClose, onStarted }: MissingAssetsDialogProps) {
  const api = useApi();
  const open = targets !== null && targets.length > 0;
  const [preview, setPreview] = useState<MissingAssetsPreviewDTO | null>(null);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const token = useRef(0);

  const load = useCallback(async (list: MissingAssetsTarget[]): Promise<void> => {
    const mine = ++token.current;
    setPreview(null);
    setError(null);
    try {
      const r = await api.missingAssetsPreview(list);
      if (mine !== token.current) return;
      if (r.ok) setPreview(r.data); else setError(r.error.message);
    } catch (e) {
      if (mine === token.current) setError(errText(e));
    }
  }, [api]);

  useEffect(() => {
    if (targets !== null && targets.length > 0) {
      setIncludeMedia(true);
      void load(targets);
    } else {
      token.current += 1;
    }
  }, [targets, load]);

  const cardTotalFiles = preview?.repos.reduce((n, r) => n + r.cardFiles, 0) ?? 0;
  const cardTotalBytes = preview?.repos.reduce((n, r) => n + r.cardBytes, 0) ?? 0;
  const allTotalFiles = preview?.repos.reduce((n, r) => n + r.cardFiles + r.mediaFiles, 0) ?? 0;
  const allTotalBytes = preview?.repos.reduce((n, r) => n + r.cardBytes + r.mediaBytes, 0) ?? 0;

  const selectedFiles = includeMedia ? allTotalFiles : cardTotalFiles;
  const selectedBytes = includeMedia ? allTotalBytes : cardTotalBytes;
  const readyRepos = preview?.repos.filter((r) => (includeMedia ? r.cardFiles + r.mediaFiles : r.cardFiles) > 0) ?? [];
  const noneRepos = preview?.repos.filter((r) => r.status === 'none' || (r.status === 'ready' && (includeMedia ? r.cardFiles + r.mediaFiles : r.cardFiles) === 0)) ?? [];
  const failedRepos = preview?.repos.filter((r) => r.status === 'failed' || r.status === 'skipped') ?? [];
  const fits = preview !== null && selectedFiles > 0 && selectedBytes <= Math.max(0, preview.freeBytes - preview.freeMarginBytes);

  const start = async (): Promise<void> => {
    if (preview === null || !fits || starting) return;
    setStarting(true);
    setError(null);
    try {
      const r = await api.missingAssetsStart(preview.previewId, { includeMedia });
      if (!r.ok) { setError(r.error.message); return; }
      toast({
        title: `Queued ${plural(r.data.queuedFiles, 'file')} across ${plural(r.data.queuedRepos, 'repo')}`,
        tone: 'success',
      });
      onStarted();
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent data-testid="missing-assets-dialog" className="w-[min(600px,calc(100vw-2rem))]">
        <DialogHeader>
          <DialogTitle>Pull missing model cards &amp; assets</DialogTitle>
          <DialogDescription>
            Checks each repo on the Hub and downloads missing README cards and assets (advancing to main when cached weights are unchanged, otherwise into the cached snapshot).
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-[13px]">
          {preview === null && error === null && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {`Checking ${plural(targets?.length ?? 0, 'repo')} on the Hub…`}
            </p>
          )}
          {preview !== null && (
            <>
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-xs font-semibold text-muted-foreground">What to download</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-1.5 hover:bg-accent/50">
                  <input type="radio" name="missing-assets-scope" checked={includeMedia} onChange={() => setIncludeMedia(true)} />
                  <span className="min-w-0 flex-1 text-foreground">Model cards and media assets</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{`${plural(allTotalFiles, 'file')} · ${formatBytes(allTotalBytes)}`}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-1.5 hover:bg-accent/50">
                  <input type="radio" name="missing-assets-scope" checked={!includeMedia} onChange={() => setIncludeMedia(false)} />
                  <span className="min-w-0 flex-1 text-foreground">Model cards only (README)</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{`${plural(cardTotalFiles, 'file')} · ${formatBytes(cardTotalBytes)}`}</span>
                </label>
              </fieldset>

              <div className="text-xs text-muted-foreground">
                {selectedFiles > 0
                  ? `${plural(readyRepos.length, 'repo')} ready · ${plural(selectedFiles, 'file')} · ${formatBytes(selectedBytes)} (${formatBytes(preview.freeBytes)} free)`
                  : 'No missing files found on the Hub for the selected scope.'}
              </div>

              {selectedFiles > 0 && !fits && (
                <p role="alert" data-testid="missing-assets-no-room" className="text-xs text-danger">
                  {`Needs ${formatBytes(selectedBytes)}, but ${formatBytes(preview.freeBytes)} is free and ${formatBytes(preview.freeMarginBytes)} must stay free.`}
                </p>
              )}

              {readyRepos.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold text-foreground">{`Will download (${readyRepos.length})`}</h4>
                  <ul className="space-y-1 text-xs">
                    {readyRepos.map((r) => {
                      const files = includeMedia ? r.cardFiles + r.mediaFiles : r.cardFiles;
                      const bytes = includeMedia ? r.cardBytes + r.mediaBytes : r.cardBytes;
                      return (
                        <li key={`${r.type}:${r.repoId}`} className="flex items-center gap-2 rounded border border-border/70 px-2 py-1">
                          <span className="min-w-0 flex-1 truncate font-mono text-foreground">{r.repoId}</span>
                          <span className="tabular-nums text-muted-foreground">{`${plural(files, 'file')} · ${formatBytes(bytes)}`}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {noneRepos.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{`Nothing to download (${noneRepos.length})`}</h4>
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {noneRepos.map((r) => (
                      <li key={`${r.type}:${r.repoId}`} className="truncate font-mono">{r.repoId}</li>
                    ))}
                  </ul>
                </div>
              )}

              {failedRepos.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold text-warning">{`Could not check (${failedRepos.length})`}</h4>
                  <ul className="space-y-1 text-xs">
                    {failedRepos.map((r) => (
                      <li key={`${r.type}:${r.repoId}`} className="rounded border border-border/70 px-2 py-1">
                        <div className="truncate font-mono text-foreground">{r.repoId}</div>
                        {r.message !== null && <div className="text-warning">{r.message}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {error !== null && <p role="alert" data-testid="missing-assets-error" className="text-danger">{error}</p>}
        </div>
        <DialogFooter>
          <Button onClick={() => { if (targets !== null && targets.length > 0) void load(targets); }} disabled={preview === null || starting}>
            Refresh
          </Button>
          <span className="ml-auto flex items-center gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button data-testid="missing-assets-start" variant="primary" size="md" disabled={!fits || starting} onClick={() => void start()}>
              {selectedFiles > 0 ? `Download ${formatBytes(selectedBytes)}` : 'Download'}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
