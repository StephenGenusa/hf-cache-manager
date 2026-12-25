import { beforeEach, expect, test } from 'vitest';
import { filterSortRepos, type FilterOptions } from '../../src/renderer/lib/repo-filter';
import { LIBRARY } from './fake-api';

beforeEach(() => expect.hasAssertions());

const base: FilterOptions = { query: '', sort: 'size', kinds: [], lmstudio: false, ollama: false, partial: false, orphaned: false, missingCard: false };
const ids = (o: Partial<FilterOptions>) => filterSortRepos(LIBRARY.repos, { ...base, ...o }).map((r) => r.repoId);

test('query is a case-insensitive substring match on the repo id', () => {
  expect(ids({ query: 'qwen' })).toEqual(['unsloth/Qwen3.6-27B-GGUF', 'Qwen/Qwen3-32B']);
  expect(ids({ query: '  QWEN3-32 ' })).toEqual(['Qwen/Qwen3-32B']);
  expect(ids({ query: 'nomatch' })).toEqual([]);
});

test('sorts: size desc, name asc, modified desc, kind then size desc', () => {
  expect(ids({ sort: 'size' })).toEqual([
    'unsloth/Qwen3.6-27B-GGUF', 'Qwen/Qwen3-32B', 'black-forest-labs/FLUX.1-dev', 'bartowski/gemma-4-31b-it-GGUF', 'org/partial']);
  expect(ids({ sort: 'name' })).toEqual([
    'bartowski/gemma-4-31b-it-GGUF', 'black-forest-labs/FLUX.1-dev', 'org/partial', 'Qwen/Qwen3-32B', 'unsloth/Qwen3.6-27B-GGUF']);
  expect(ids({ sort: 'modified' })).toEqual([
    'bartowski/gemma-4-31b-it-GGUF', 'unsloth/Qwen3.6-27B-GGUF', 'black-forest-labs/FLUX.1-dev', 'Qwen/Qwen3-32B', 'org/partial']);
  expect(ids({ sort: 'kind' })).toEqual([
    'unsloth/Qwen3.6-27B-GGUF', 'bartowski/gemma-4-31b-it-GGUF', 'org/partial', 'black-forest-labs/FLUX.1-dev', 'Qwen/Qwen3-32B']);
});

test('filters combine with AND', () => {
  expect(ids({ kinds: ['gguf'] })).toEqual(['unsloth/Qwen3.6-27B-GGUF', 'bartowski/gemma-4-31b-it-GGUF', 'org/partial']);
  expect(ids({ kinds: ['gguf', 'diffusers'], lmstudio: true })).toEqual(['unsloth/Qwen3.6-27B-GGUF', 'bartowski/gemma-4-31b-it-GGUF']);
  expect(ids({ ollama: true })).toEqual(['unsloth/Qwen3.6-27B-GGUF']);
  expect(ids({ lmstudio: true, ollama: true, kinds: ['diffusers'] })).toEqual([]);
  expect(ids({ partial: true })).toEqual(['org/partial']);
  expect(ids({ partial: true, query: 'qwen' })).toEqual([]);
  const withOrphan = LIBRARY.repos.map((r, i) => (i === 1 ? { ...r, orphanBlobs: 2 } : r));
  expect(filterSortRepos(withOrphan, { ...base, orphaned: true }).map((r) => r.repoId)).toEqual(['black-forest-labs/FLUX.1-dev']);
  const withoutCard = LIBRARY.repos.map((r, i) => (i === 2 ? { ...r, hasModelCard: false } : r));
  expect(filterSortRepos(withoutCard, { ...base, missingCard: true }).map((r) => r.repoId)).toEqual(['Qwen/Qwen3-32B']);
});

test('does not mutate its input and ties break by repo id', () => {
  const copy = [...LIBRARY.repos];
  const same = [{ ...LIBRARY.repos[0]!, repoId: 'b/x' }, { ...LIBRARY.repos[0]!, repoId: 'a/x' }];
  expect(filterSortRepos(same, base).map((r) => r.repoId)).toEqual(['a/x', 'b/x']);
  filterSortRepos(LIBRARY.repos, { ...base, sort: 'name' });
  expect(LIBRARY.repos).toEqual(copy);
});

test('3-tier tags filter by capability, specialty and format, combining OR within tier and AND across tiers', () => {
  const tagged = LIBRARY.repos.map((r) => {
    if (r.repoId === 'unsloth/Qwen3.6-27B-GGUF') return { ...r, tags: ['vision', 'text', 'reasoning'] as const };
    if (r.repoId === 'black-forest-labs/FLUX.1-dev') return { ...r, tags: ['image-gen'] as const };
    if (r.repoId === 'Qwen/Qwen3-32B') return { ...r, tags: ['text', 'code', 'mlx'] as const };
    if (r.repoId === 'bartowski/gemma-4-31b-it-GGUF') return { ...r, tags: ['vision', 'text'] as const };
    return { ...r, tags: ['embedding', 'onnx'] as const };
  }).map((r) => ({ ...r, tags: [...r.tags] }));
  const run = (o: Partial<FilterOptions>) => filterSortRepos(tagged, { ...base, ...o }).map((r) => r.repoId);

  expect(run({ capabilities: ['vision'] })).toEqual(['unsloth/Qwen3.6-27B-GGUF', 'bartowski/gemma-4-31b-it-GGUF']);
  expect(run({ capabilities: ['image-gen', 'embedding'] })).toEqual(['black-forest-labs/FLUX.1-dev', 'org/partial']);
  expect(run({ capabilities: ['vision'], specialties: ['reasoning'] })).toEqual(['unsloth/Qwen3.6-27B-GGUF']);
  expect(run({ specialties: ['code'] })).toEqual(['Qwen/Qwen3-32B']);
  expect(run({ formats: ['mlx'] })).toEqual(['Qwen/Qwen3-32B']);
  expect(run({ formats: ['mlx', 'onnx'] })).toEqual(['Qwen/Qwen3-32B', 'org/partial']);
  // Format tier unions RepoKind chips and Tier-3 FormatTag chips (OR within Format tier)
  expect(run({ kinds: ['diffusers'], formats: ['mlx'] })).toEqual(['Qwen/Qwen3-32B', 'black-forest-labs/FLUX.1-dev']);
  // Cross-tier combines with AND: Format (GGUF or MLX) AND Capability (Vision)
  expect(run({ kinds: ['gguf'], formats: ['mlx'], capabilities: ['vision'] })).toEqual(['unsloth/Qwen3.6-27B-GGUF', 'bartowski/gemma-4-31b-it-GGUF']);
});
