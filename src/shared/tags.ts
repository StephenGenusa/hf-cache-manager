// Shared 3-tier tag metadata (canonical ordering, tier membership and display labels).
// Type-only imports from core so this file stays safe for both Node and renderer builds.
import type { CapabilityTag, FormatTag, RepoTag, SpecialtyTag } from '../core/types';

export type TagTier = 'capability' | 'specialty' | 'format';

/** Tier 1: core model capabilities / modalities, in canonical display order. */
export const CAPABILITY_TAGS: readonly CapabilityTag[] = [
  'vision', 'text', 'embedding', 'reranker', 'image-gen', 'video-gen', 'audio',
];

/** Tier 2: specialized task / domain sub-types, in canonical display order. */
export const SPECIALTY_TAGS: readonly SpecialtyTag[] = [
  'reasoning', 'code', 'ocr', 'omni', 'cv', '3d', 'tool-use',
];

/** Tier 3: packaging / quantization format tags complementing `RepoKind`, in canonical display order. */
export const FORMAT_TAGS: readonly FormatTag[] = [
  'mlx', 'onnx', 'exl', 'awq', 'gptq', 'fp8', 'nvfp4', 'bnb',
];

/** Canonical ordering across all 3 tiers. */
export const TAG_ORDER: readonly RepoTag[] = [
  ...CAPABILITY_TAGS,
  ...SPECIALTY_TAGS,
  ...FORMAT_TAGS,
];

export const TAG_LABEL: Record<RepoTag, string> = {
  vision: 'Vision',
  text: 'Text / Chat',
  embedding: 'Embedding',
  reranker: 'Reranker',
  'image-gen': 'Image Gen',
  'video-gen': 'Video Gen',
  audio: 'Audio / Speech',
  reasoning: 'Reasoning',
  code: 'Code',
  ocr: 'OCR / Doc',
  omni: 'Omni',
  cv: 'Computer Vision',
  '3d': '3D',
  'tool-use': 'Tool calling',
  mlx: 'MLX',
  onnx: 'ONNX',
  exl: 'EXL2/3',
  awq: 'AWQ',
  gptq: 'GPTQ',
  fp8: 'FP8',
  nvfp4: 'NVFP4',
  bnb: 'BnB',
};

const CAPABILITY_SET: ReadonlySet<string> = new Set(CAPABILITY_TAGS);
const SPECIALTY_SET: ReadonlySet<string> = new Set(SPECIALTY_TAGS);
const FORMAT_SET: ReadonlySet<string> = new Set(FORMAT_TAGS);

export const isCapabilityTag = (tag: RepoTag): tag is CapabilityTag => CAPABILITY_SET.has(tag);
export const isSpecialtyTag = (tag: RepoTag): tag is SpecialtyTag => SPECIALTY_SET.has(tag);
export const isFormatTag = (tag: RepoTag): tag is FormatTag => FORMAT_SET.has(tag);

export function tagTier(tag: RepoTag): TagTier {
  if (CAPABILITY_SET.has(tag)) return 'capability';
  if (SPECIALTY_SET.has(tag)) return 'specialty';
  return 'format';
}
