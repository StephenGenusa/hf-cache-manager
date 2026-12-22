import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import { Toaster, resetToasts } from '../../src/renderer/components/ui/toast';
import { useDownloads } from '../../src/renderer/state/downloads';
import { useSessionLog } from '../../src/renderer/state/session-log';
import type { DownloadDoneDTO, DownloadItemDTO, DownloadProgressDTO } from '../../src/shared/api';
import { makeFakeApi, renderWithProviders } from './fake-api';

const item = (over: Partial<DownloadItemDTO['files'][number]> = {}, id = 'dl1'): DownloadItemDTO => ({
  id, repoId: 'org/model', type: 'model', revision: 'main', commit: 'a'.repeat(40),
  files: [{ path: 'model-Q4_K_M.gguf', size: 10_000_000_000, state: 'paused', bytes: 2_000_000_000, error: null, ...over }],
});
const queue = (items: DownloadItemDTO[]) => () => Promise.resolve({ ok: true as const, data: { items, disabledReason: null, notes: [] } });

beforeEach(() => {
  expect.hasAssertions();
  useDownloads.setState({ items: [], live: {}, disabledReason: null });
  useSessionLog.getState().clear();
  resetToasts();
});

async function open() {
  const user = userEvent.setup();
  await user.click(screen.getByTestId('btn-downloads'));
  return { user, drawer: await screen.findByTestId('downloads-drawer') };
}

test('restored items appear paused at startup with the badge count, and Resume calls the API', async () => {
  const resume = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item()]), downloadResume: resume }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toHaveTextContent('1'));
  const { user, drawer } = await open();
  expect(within(drawer).getByTestId('download-state')).toHaveTextContent('Paused');
  expect(drawer).toHaveTextContent('2.0 GB / 10.0 GB');
  await user.click(within(drawer).getByRole('button', { name: 'Resume' }));
  expect(resume).toHaveBeenCalledWith('dl1');
});

test('progress shows bytes, speed and time left (throttled), and Pause calls the API', async () => {
  let push: (p: DownloadProgressDTO) => void = () => undefined;
  const pause = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
  renderWithProviders(<App />, makeFakeApi({
    downloads: queue([item({ state: 'downloading' })]), downloadPause: pause,
    onDownloadProgress: (cb) => { push = cb; return () => undefined; },
  }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { user, drawer } = await open();
  act(() => push({ id: 'dl1', path: 'model-Q4_K_M.gguf', state: 'downloading', bytes: 5_000_000_000, size: 10_000_000_000, bytesPerSec: 100_000_000, error: null }));
  await waitFor(() => expect(drawer).toHaveTextContent('5.0 GB / 10.0 GB'));
  expect(drawer).toHaveTextContent('100.0 MB/s');
  expect(drawer).toHaveTextContent('50 s left');
  await user.click(within(drawer).getByRole('button', { name: 'Pause' }));
  expect(pause).toHaveBeenCalledWith('dl1');
});

test.each([
  ['waiting-other', 'Another program is downloading this file — waiting'],
  ['paused-disk', 'Paused: disk nearly full'],
] as const)('%s shows its reason', async (state, text) => {
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ state })]) }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { drawer } = await open();
  expect(within(drawer).getByTestId('download-state')).toHaveTextContent(text);
});

test('waiting-other caused by an internal deletion or sync shows Waiting and the actual reason note', async () => {
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ state: 'waiting-other', error: 'waiting for a deletion or sync to finish' })]) }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { drawer } = await open();
  expect(within(drawer).getByTestId('download-state')).toHaveTextContent('Waiting');
  expect(within(drawer).getByTestId('download-progress-note')).toHaveTextContent('waiting for a deletion or sync to finish');
});

test('setItems replaces stale live state when main reports a different state, while preserving newer bytes within the same state', () => {
  const f = item({ state: 'downloading', bytes: 100 });
  useDownloads.getState().setItems([f], null);
  useDownloads.getState().applyProgress([{ id: 'dl1', path: 'model-Q4_K_M.gguf', state: 'downloading', bytes: 500, size: 10_000_000_000, bytesPerSec: 1000, error: null }]);
  // Same state with older byte count in listing: keeps live progress
  useDownloads.getState().setItems([item({ state: 'downloading', bytes: 200 })], null);
  expect(useDownloads.getState().live['dl1\nmodel-Q4_K_M.gguf']?.bytes).toBe(500);
  // Different state in listing (e.g. main transitioned to done): drops stale live entry
  useDownloads.getState().setItems([item({ state: 'done', bytes: 10_000_000_000 })], null);
  expect(useDownloads.getState().live['dl1\nmodel-Q4_K_M.gguf']).toBeUndefined();
});

test('a failed file shows its error with the path and Retry resumes', async () => {
  const resume = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ state: 'failed', error: 'Cannot write /data/models/hub/x.incomplete' })]), downloadResume: resume }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { user, drawer } = await open();
  expect(within(drawer).getByTestId('download-error')).toHaveTextContent('Cannot write /data/models/hub/x.incomplete');
  await user.click(within(drawer).getByRole('button', { name: 'Retry' }));
  expect(resume).toHaveBeenCalledWith('dl1');
});

test('Cancel asks first and only then calls the API', async () => {
  const cancel = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item()]), downloadCancel: cancel }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { user, drawer } = await open();
  await user.click(within(drawer).getByRole('button', { name: 'Cancel' }));
  expect(cancel).not.toHaveBeenCalled();
  expect(drawer).toHaveTextContent('Cancel this download? The partial file stays on disk.');
  await user.click(within(drawer).getByRole('button', { name: 'Cancel download' }));
  expect(cancel).toHaveBeenCalledWith('dl1');
});

test('downloadDone invalidates the library, logs it and toasts an offer that opens the Sync preview', async () => {
  let done: (d: DownloadDoneDTO) => void = () => undefined;
  let scans = 0;
  const base = makeFakeApi();
  const user = userEvent.setup();
  renderWithProviders(<Toaster><App /></Toaster>, makeFakeApi({
    scan: () => { scans++; return base.scan(); },
    onDownloadDone: (cb) => { done = cb; return () => undefined; },
  }));
  await waitFor(() => expect(scans).toBe(1));
  act(() => done({ id: 'dl1', repoId: 'org/model', type: 'model' }));
  expect(await screen.findByText('Downloaded org/model. Sync LM Studio + Ollama?')).toBeInTheDocument();
  await waitFor(() => expect(scans).toBe(2));
  expect(useSessionLog.getState().entries.map((e) => e.text)).toContain('Downloaded org/model');
  expect(screen.queryByRole('dialog')).toBeNull();   // the Sync preview opens only on the button
  await user.click(screen.getByRole('button', { name: 'Open Sync preview' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});

test('Escape closes the drawer and focus goes back to the Downloads button', async () => {
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item()]) }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { user } = await open();
  expect(screen.getByTestId('btn-downloads')).toHaveFocus();
  await user.click(screen.getByTestId('downloads-drawer'));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByTestId('downloads-drawer')).toBeNull());
  expect(screen.getByTestId('btn-downloads')).toHaveFocus();
});

test('a done file shows its note (a ref left as it was, a partial file left behind)', async () => {
  const note = 'refs/main was moved by another download meanwhile; not changed';
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ state: 'done', bytes: 10_000_000_000, error: note }), item({ state: 'paused' }, 'dl2')]) }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { drawer } = await open();
  expect(within(drawer).getByTestId('download-note')).toHaveTextContent(note);
  expect(within(drawer).queryByTestId('download-error')).toBeNull();
});

test('a finished download has no Cancel: Clear drops it from the list at once (nothing on disk changes)', async () => {
  const cancel = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ state: 'done', bytes: 10_000_000_000 })]), downloadCancel: cancel }));
  const { user, drawer } = await open();
  await within(drawer).findByTestId('download-item');
  expect(within(drawer).queryByRole('button', { name: 'Cancel' })).toBeNull();
  await user.click(within(drawer).getByRole('button', { name: 'Clear' }));
  expect(within(drawer).queryByRole('alertdialog')).toBeNull();
  expect(cancel).toHaveBeenCalledWith('dl1');
});

test('an unfinished download has Cancel and no Clear', async () => {
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item()]) }));
  const { drawer } = await open();
  await within(drawer).findByTestId('download-item');
  expect(within(drawer).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  expect(within(drawer).queryByRole('button', { name: 'Clear' })).toBeNull();
});

test('a file that is verifying shows what is being checked, so a long check of the unchanged files does not look stuck', async () => {
  const note = 'Checking 6 unchanged files already in the cache before linking them: 21.0 GB of 57.7 GB';
  renderWithProviders(<App />, makeFakeApi({ downloads: queue([item({ path: 'README.md', size: 3354, bytes: 3354, state: 'verifying', error: note })]) }));
  const { drawer } = await open();
  expect(within(drawer).getByTestId('download-state')).toHaveTextContent('Verifying');
  expect(within(drawer).getByTestId('download-progress-note')).toHaveTextContent(note);
});

test('drawer and scroll list isolate compositing/scrollbar layout and keep downloading rate row height stable when speed drops to zero', async () => {
  let push: (p: DownloadProgressDTO) => void = () => undefined;
  renderWithProviders(<App />, makeFakeApi({
    downloads: queue([item({ state: 'downloading' })]),
    onDownloadProgress: (cb) => { push = cb; return () => undefined; },
  }));
  await waitFor(() => expect(screen.getByTestId('downloads-badge')).toBeInTheDocument());
  const { drawer } = await open();

  // Compositor isolation on the fixed drawer and stable scrollbar gutter + paint containment on the scroll container
  expect(drawer.className).toContain('isolate');
  expect(drawer.className).toContain('will-change-transform');
  expect(drawer.className).toContain('[contain:layout_style]');
  const scroller = within(drawer).getByTestId('downloads-scroll');
  expect(scroller.className).toContain('[scrollbar-gutter:stable]');
  expect(scroller.className).toContain('[contain:layout_paint]');
  expect(scroller.className).toContain('will-change-transform');

  // Main pane behind the drawer also isolates layout/paint
  expect(screen.getByTestId('right-pane').className).toContain('[contain:layout_paint]');

  // Downloading row reserves a fixed-height tabular-nums rate line even when bytesPerSec momentarily drops to 0
  const rate = within(drawer).getByTestId('download-rate');
  expect(rate.className).toContain('min-h-4');
  expect(rate.className).toContain('tabular-nums');

  act(() => push({ id: 'dl1', path: 'model-Q4_K_M.gguf', state: 'downloading', bytes: 5_000_000_000, size: 10_000_000_000, bytesPerSec: 100_000_000, error: null }));
  await waitFor(() => expect(rate).toHaveTextContent('100.0 MB/s'));
  expect(rate).toHaveTextContent('50 s left');

  // Speed dropping to 0 keeps the rate line mounted (no row-height collapse / scrollbar oscillation)
  act(() => push({ id: 'dl1', path: 'model-Q4_K_M.gguf', state: 'downloading', bytes: 5_000_000_000, size: 10_000_000_000, bytesPerSec: 0, error: null }));
  await waitFor(() => expect(rate.textContent?.trim()).toBe(''));
  expect(within(drawer).getByTestId('download-rate')).toBeInTheDocument();

  // Transitioning to done removes the rate line and swaps Cancel -> Clear
  act(() => push({ id: 'dl1', path: 'model-Q4_K_M.gguf', state: 'done', bytes: 10_000_000_000, size: 10_000_000_000, bytesPerSec: 0, error: null }));
  await waitFor(() => expect(within(drawer).queryByTestId('download-rate')).toBeNull());
  expect(within(drawer).getByRole('button', { name: 'Clear' })).toBeInTheDocument();
});
