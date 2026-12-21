import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from '../../src/renderer/App';
import { resetToasts } from '../../src/renderer/components/ui/toast';
import type { MissingAssetsPreviewDTO } from '../../src/shared/api';
import { FLUX_DETAIL, LIBRARY, makeFakeApi, NO_UPDATE_CHECK, QWEN_DETAIL, renderWithProviders } from './fake-api';

beforeEach(() => {
  expect.hasAssertions();
  resetToasts();
});

const PREVIEW: MissingAssetsPreviewDTO = {
  previewId: '22222222-2222-4222-8222-222222222222',
  freeBytes: 500_000_000_000,
  freeMarginBytes: 5_000_000_000,
  repos: [
    { repoId: 'Qwen/Qwen3-32B', type: 'model', status: 'ready', cardFiles: 1, cardBytes: 12_000, mediaFiles: 3, mediaBytes: 40_000_000, message: null },
    { repoId: 'black-forest-labs/FLUX.1-dev', type: 'model', status: 'none', cardFiles: 0, cardBytes: 0, mediaFiles: 0, mediaBytes: 0, message: null },
    { repoId: 'org/partial', type: 'model', status: 'failed', cardFiles: 0, cardBytes: 0, mediaFiles: 0, mediaBytes: 0, message: 'Gated: accept the terms on huggingface.co' },
  ],
};

test('No model card filter chip shows missing-card repos, contextual pull bar, toggle between cards-only and cards+media, and starts download into drawer', async () => {
  const user = userEvent.setup();
  const repos = LIBRARY.repos.map((r) =>
    r.repoId === 'Qwen/Qwen3-32B' || r.repoId === 'black-forest-labs/FLUX.1-dev' || r.repoId === 'org/partial'
      ? { ...r, hasModelCard: false }
      : { ...r, hasModelCard: true });
  const missingAssetsPreview = vi.fn(() => Promise.resolve({ ok: true as const, data: PREVIEW }));
  const missingAssetsStart = vi.fn(() => Promise.resolve({ ok: true as const, data: { queuedRepos: 1, queuedFiles: 1, ids: ['dl-card'] } }));

  renderWithProviders(<App />, makeFakeApi({
    scan: () => Promise.resolve({ ok: true, data: { ...LIBRARY, repos } }),
    missingAssetsPreview,
    missingAssetsStart,
  }));

  await screen.findAllByTestId('repo-row');
  expect(screen.queryByTestId('missing-cards-bar')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'No model card' }));
  const bar = await screen.findByTestId('missing-cards-bar');
  expect(bar).toHaveTextContent('3 repos missing a model card');
  expect(screen.getAllByTestId('repo-row').map((r) => r.getAttribute('data-repo-id')).sort())
    .toEqual(['Qwen/Qwen3-32B', 'black-forest-labs/FLUX.1-dev', 'org/partial']);

  await user.click(within(bar).getByRole('button', { name: /Pull cards & assets/ }));
  const dialog = await screen.findByTestId('missing-assets-dialog');
  await waitFor(() => expect(missingAssetsPreview).toHaveBeenCalledTimes(1));
  expect(missingAssetsPreview).toHaveBeenCalledWith(expect.arrayContaining([
    { repoId: 'Qwen/Qwen3-32B', type: 'model' },
    { repoId: 'black-forest-labs/FLUX.1-dev', type: 'model' },
    { repoId: 'org/partial', type: 'model' },
  ]));

  // Default mode: Model cards and media assets (4 files · ~40.0 MB)
  expect(dialog).toHaveTextContent('4 files');
  expect(dialog).toHaveTextContent('40.0 MB');
  expect(dialog).toHaveTextContent('Gated: accept the terms on huggingface.co');
  expect(within(dialog).getByTestId('missing-assets-start')).toHaveTextContent('Download 40.0 MB');

  // Switching to Model cards only updates counts & size immediately without re-querying the Hub
  await user.click(within(dialog).getByLabelText(/Model cards only/));
  expect(missingAssetsPreview).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByTestId('missing-assets-start')).toHaveTextContent('Download 12.0 kB');

  // Confirming calls missingAssetsStart({ includeMedia: false }), closes dialog, and opens Downloads drawer
  await user.click(within(dialog).getByTestId('missing-assets-start'));
  await waitFor(() => expect(missingAssetsStart).toHaveBeenCalledWith(PREVIEW.previewId, { includeMedia: false }));
  await waitFor(() => expect(screen.queryByTestId('missing-assets-dialog')).toBeNull());
  expect(screen.getByTestId('downloads-drawer')).toBeInTheDocument();
});

test('RepoDetail shows Pull model card & assets only for repos without a model card, and offline mode disables the bulk button', async () => {
  const user = userEvent.setup();
  const missingAssetsPreview = vi.fn(() => Promise.resolve({
    ok: true as const,
    data: { ...PREVIEW, repos: [PREVIEW.repos[0]!] },
  }));
  const repos = LIBRARY.repos.map((r) => (r.repoId === FLUX_DETAIL.repoId ? { ...r, hasModelCard: false } : { ...r, hasModelCard: true }));

  renderWithProviders(<App />, makeFakeApi({
    scan: () => Promise.resolve({ ok: true, data: { ...LIBRARY, repos } }),
    repoDetail: (id) => Promise.resolve({
      ok: true,
      data: id === FLUX_DETAIL.repoId ? { ...FLUX_DETAIL, hasModelCard: false } : { ...QWEN_DETAIL, hasModelCard: true },
    }),
    updateCheck: () => Promise.resolve({ ok: true, data: { ...NO_UPDATE_CHECK, disabledReason: 'Offline mode is on (HF_HUB_OFFLINE)' } }),
    missingAssetsPreview,
  }));

  await screen.findAllByTestId('repo-row');
  // Bulk button is disabled when offline
  await user.click(screen.getByRole('button', { name: 'No model card' }));
  const bar = await screen.findByTestId('missing-cards-bar');
  expect(within(bar).getByRole('button', { name: /Pull cards & assets/ })).toBeDisabled();

  // Turn off filter so we can open both repos
  await user.click(screen.getByRole('button', { name: 'No model card' }));

  // Repo WITH model card: no missing-card bar in RepoDetail
  await user.click(screen.getAllByTestId('repo-row').find((r) => r.getAttribute('data-repo-id') === QWEN_DETAIL.repoId)!);
  await screen.findByTestId('repo-detail-header');
  expect(screen.queryByTestId('repo-missing-card')).toBeNull();

  // Repo WITHOUT model card: shows RepoDetail missing-card bar (disabled when offline)
  await user.click(screen.getAllByTestId('repo-row').find((r) => r.getAttribute('data-repo-id') === FLUX_DETAIL.repoId)!);
  const repoBar = await screen.findByTestId('repo-missing-card');
  expect(repoBar).toHaveTextContent('No model card cached');
  expect(within(repoBar).getByRole('button', { name: /Pull model card & assets/ })).toBeDisabled();
});

test('RepoDetail Pull model card & assets opens the dialog for that single repo when online', async () => {
  const user = userEvent.setup();
  const missingAssetsPreview = vi.fn(() => Promise.resolve({
    ok: true as const,
    data: { ...PREVIEW, repos: [{ ...PREVIEW.repos[0]!, repoId: FLUX_DETAIL.repoId }] },
  }));

  renderWithProviders(<App />, makeFakeApi({
    repoDetail: () => Promise.resolve({ ok: true, data: { ...FLUX_DETAIL, hasModelCard: false } }),
    missingAssetsPreview,
  }));

  await screen.findAllByTestId('repo-row');
  await user.click(screen.getAllByTestId('repo-row').find((r) => r.getAttribute('data-repo-id') === FLUX_DETAIL.repoId)!);
  const repoBar = await screen.findByTestId('repo-missing-card');
  await user.click(within(repoBar).getByRole('button', { name: /Pull model card & assets/ }));
  await screen.findByTestId('missing-assets-dialog');
  await waitFor(() => expect(missingAssetsPreview).toHaveBeenCalledWith([{ repoId: FLUX_DETAIL.repoId, type: 'model' }]));
});
