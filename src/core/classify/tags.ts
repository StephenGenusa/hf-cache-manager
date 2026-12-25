// Offline 3-tier tag classification using only files in the repo's current snapshot.
// Signal hierarchy: structural files & JSON configs -> model card YAML front matter -> repo name tokens.
// Every file on disk is untrusted: JSON parsing and text reads fail closed without throwing.
import { readTextSync } from '../fsx';
import type { Repo, RepoKind, RepoTag, SnapshotFile } from '../types';
import { detectFormat } from '../../shared/knowledge/rules';
import { TAG_ORDER } from '../../shared/tags';
import { readFrontMatter, type FrontMatter } from './diffusion-signal';
import { isMmproj } from './gguf-names';
import type { ReadText } from './classify';

const defaultReadText: ReadText = (p) => readTextSync(p, 1 << 20);

type JsonObj = Record<string, unknown>;

const isRoot = (f: SnapshotFile): boolean => !f.relpath.includes('/');
const baseName = (relpath: string): string => relpath.slice(relpath.lastIndexOf('/') + 1).toLowerCase();

function parseJsonObject(text: string | null): JsonObj | null {
  if (text === null) return null;
  try {
    const j: unknown = JSON.parse(text);
    return typeof j === 'object' && j !== null && !Array.isArray(j) ? (j as JsonObj) : null;
  } catch {
    return null;
  }
}

const isObj = (v: unknown): v is JsonObj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function splitNameTokens(repoId: string): string[] {
  const leaf = repoId.slice(repoId.lastIndexOf('/') + 1);
  return leaf.split(/[^A-Za-z0-9]+/).filter(Boolean).map((t) => t.toLowerCase());
}

// ---- Structural & front-matter signal tables ----

const VISION_PIPELINES: ReadonlySet<string> = new Set([
  'image-text-to-text', 'visual-question-answering', 'video-text-to-text', 'any-to-any',
]);
const VISION_CARD_TAGS: ReadonlySet<string> = new Set(['vision', 'image-text-to-text', 'multimodal', 'vlm']);
const VISION_ARCH_RE = /(?:^|[_-])(?:vl|vlm)(?:$|[_-])|llava|paligemma|pixtral|internvl|idefics|mllama|molmo|minicpmv|florence|smolvlm|qwen2_?vl|qwen2_5_vl|qwen3_?vl|kimi_vl|llama4|mistral3|aya_vision|phi3_v|phi4mm/i;
const VISION_NAME_TOKEN_RE = /^(?:vl|vlm|vision|llava|pixtral|internvl|paligemma|idefics\d*|molmo|smolvlm|minicpmv)$/i;

const EMBED_FILES: ReadonlySet<string> = new Set([
  'modules.json', 'sentence_bert_config.json', 'config_sentence_transformers.json',
]);
const EMBED_PIPELINES: ReadonlySet<string> = new Set(['feature-extraction', 'sentence-similarity']);
const EMBED_CARD_TAGS: ReadonlySet<string> = new Set(['sentence-transformers', 'text-embeddings-inference', 'embeddings']);
const EMBED_ARCH_RE = /embedding|sentencetransformer|nomicbert|mpnetmodel|flagembedding|colbert/i;

const RERANK_CARD_TAGS: ReadonlySet<string> = new Set(['reranker', 'text-ranking', 'cross-encoder']);

const IMAGE_GEN_PIPELINES: ReadonlySet<string> = new Set([
  'text-to-image', 'image-to-image', 'unconditional-image-generation',
]);
const VIDEO_GEN_PIPELINES: ReadonlySet<string> = new Set([
  'text-to-video', 'image-to-video', 'video-to-video',
]);
const VIDEO_CLASS_RE = /video|wan|ltx|mochi|cogvideo|hunyuanvideo|allegro|animatediff|svd|stablevideodiffusion|skyreels|framepack|cosmos/i;
const VIDEO_NAME_RE = /(?:^|[^a-z0-9])(?:wan2|ltx-?video|cogvideo|hunyuan-?video|mochi-?1|animatediff|skyreels|text-?to-?video|img2vid|t2v|i2v)(?:$|[^a-z0-9])/i;

const AUDIO_PIPELINES: ReadonlySet<string> = new Set([
  'automatic-speech-recognition', 'text-to-speech', 'text-to-audio', 'audio-to-audio',
  'audio-classification', 'audio-text-to-text', 'voice-activity-detection',
]);
const AUDIO_CARD_TAGS: ReadonlySet<string> = new Set([
  'automatic-speech-recognition', 'text-to-speech', 'tts', 'asr', 'stt', 'audio', 'speech', 'music', 'whisper',
]);
const AUDIO_ARCH_RE = /whisper|wav2vec|hubert|speecht5|bark|musicgen|encodec|mimi|moshi|parler|kokoro|orpheus|chatterbox|f5_?tts|fish_?speech|qwen2_?audio|qwen2_5_omni|qwen3_omni|ultravox|seamless|moonshine|parakeet|canary|vits|fastspeech|xtts|audioldm|stable_audio/i;
const AUDIO_CLASS_RE = /audio|music|speech|acestep/i;
const AUDIO_FE_RE = /whisper|wav2vec|speech|audio|mel|seamless|clap|encodec/i;
const AUDIO_NAME_TOKEN_RE = /^(?:whisper|kokoro|orpheus|chatterbox|parakeet|moonshine|musicgen|audioldm|bark|xtts|tts|asr|stt|speech|audio|acestep)$/i;

const TEXT_PIPELINES: ReadonlySet<string> = new Set(['text-generation', 'text2text-generation', 'conversational']);
const CAUSAL_ARCH_RE = /(?:ForCausalLM|LMHeadModel)$/;
const CONDGEN_ARCH_RE = /ForConditionalGeneration$/;

const REASONING_TEMPLATE_RE = /<think>|<\/think>|<\|thought\|>|<\|begin_of_thought\|>|enable_thinking/;
const REASONING_CARD_TAGS: ReadonlySet<string> = new Set(['reasoning', 'thinking', 'cot', 'chain-of-thought']);
const REASONING_NAME_TOKEN_RE = /^(?:r1|qwq|thinking|reasoning|reasoner)$/i;

const CODE_CARD_TAGS: ReadonlySet<string> = new Set(['code', 'coding', 'code-generation', 'programming']);
const CODE_NAME_TOKEN_RE = /^(?:coder|coding|codestral|devstral|starcoder\d*|codellama|codegemma|codeqwen|opencoder|magicoder|wizardcoder|sqlcoder)$/i;

const OCR_PIPELINES: ReadonlySet<string> = new Set(['document-question-answering', 'table-question-answering']);
const OCR_CARD_TAGS: ReadonlySet<string> = new Set(['ocr', 'document-parsing', 'document-understanding', 'document-ai']);
const OCR_ARCH_RE = /donut|nougat|trocr|got_?ocr|deepseek_?ocr|surya|florence|layoutlm|pix2struct|udop/i;
const OCR_NAME_TOKEN_RE = /(?:^ocr\d*$|ocr\d*$|^(?:nougat|donut|surya|docling)$)/i;

const OMNI_ARCH_RE = /omni|minicpmo|phi4mm/i;
const OMNI_CARD_TAGS: ReadonlySet<string> = new Set(['omni', 'any-to-any']);

const CV_PIPELINES: ReadonlySet<string> = new Set([
  'object-detection', 'image-segmentation', 'depth-estimation', 'image-classification',
  'zero-shot-image-classification', 'zero-shot-object-detection', 'image-feature-extraction',
  'mask-generation', 'keypoint-detection', 'image-to-image-super-resolution',
]);
const CV_CARD_TAGS: ReadonlySet<string> = new Set([
  'controlnet', 'object-detection', 'image-segmentation', 'depth-estimation', 'upscaler', 'super-resolution',
]);
const CV_ARCH_RE = /ForObjectDetection|ForImageClassification|ForSemanticSegmentation|ForUniversalSegmentation|ForInstanceSegmentation|ForDepthEstimation|ForKeypointDetection|ForImageSegmentation|ForMaskGeneration|ControlNetModel|CLIPModel|Siglip2?Model|Dinov2Model|SwinModel|ViTModel|ConvNextModel|Sam2?Model|YolosModel|DetrModel|RTDetr|DepthAnything/i;
const CV_NAME_TOKEN_RE = /^(?:yolo\w*|sam\d*|controlnet|esrgan|realesrgan|siglip\d*|dinov\d*|rmbg|birefnet|vit)$/i;

const THREE_D_PIPELINES: ReadonlySet<string> = new Set(['image-to-3d', 'text-to-3d']);
const THREE_D_CARD_TAGS: ReadonlySet<string> = new Set(['3d', 'image-to-3d', 'text-to-3d', '3d-generation', 'mesh']);
const THREE_D_NAME_TOKEN_RE = /^(?:triposr|trellis|hunyuan3d|instantmesh|wonder3d|spar3d|sf3d|meshanything|partcrafter|zero123\w*)$/i;

const TOOL_TEMPLATE_RE = /\{[%{][^}%]*\btools\b|<tool_call>|<\|tool_call\|>|\[TOOL_CALLS\]|\btool_calls\b/;
const TOOL_CARD_TAGS: ReadonlySet<string> = new Set(['function-calling', 'tool-use', 'tool-calling', 'tools']);

function extractChatTemplate(tokConfig: JsonObj | null, templateFile: string | null): string {
  const parts: string[] = [];
  if (templateFile !== null) parts.push(templateFile);
  if (tokConfig !== null) {
    if (typeof tokConfig.chat_template === 'string') parts.push(tokConfig.chat_template);
    else if (Array.isArray(tokConfig.chat_template)) {
      for (const item of tokConfig.chat_template) {
        if (isObj(item) && typeof item.template === 'string') parts.push(item.template);
      }
    }
    if (isObj(tokConfig.added_tokens_decoder)) {
      for (const v of Object.values(tokConfig.added_tokens_decoder)) {
        if (isObj(v) && typeof v.content === 'string') parts.push(v.content);
      }
    }
  }
  return parts.join('\n');
}

function hasCardTag(card: FrontMatter, set: ReadonlySet<string>): boolean {
  return card.tags.some((t) => set.has(t));
}

/**
 * Classifies a model repo into 3 orthogonal tiers of tags (Capability, Specialty, Format),
 * returned deduplicated in canonical `TAG_ORDER`. Datasets and spaces always return `[]`.
 */
export function detectTags(repo: Repo, kinds: readonly RepoKind[], readText: ReadText = defaultReadText): RepoTag[] {
  if (repo.type !== 'model') return [];

  const files = repo.files.filter((f) => f.isCurrent);
  const root = files.filter(isRoot);
  const relpaths = files.map((f) => f.relpath);
  const lowerPaths = relpaths.map((p) => p.toLowerCase());
  const rootByLower = new Map<string, SnapshotFile>();
  for (const f of root) rootByLower.set(f.relpath.toLowerCase(), f);
  const readRoot = (name: string): string | null => {
    const f = rootByLower.get(name);
    return f === undefined ? null : readText(f.linkPath);
  };

  const config = parseJsonObject(readRoot('config.json'));
  const modelIndex = parseJsonObject(readRoot('model_index.json'));
  const readmeText = readRoot('readme.md');
  const card: FrontMatter = readmeText === null ? { pipelineTag: null, libraryName: null, tags: [] } : readFrontMatter(readmeText);
  const tokConfig = parseJsonObject(readRoot('tokenizer_config.json'));
  const chatTemplateFile = readRoot('chat_template.jinja') ?? readRoot('chat_template.json');
  const preproc = parseJsonObject(readRoot('feature_extractor_config.json') ?? readRoot('preprocessor_config.json'));

  const modelType = str(config?.model_type);
  const className = str(config?._class_name);
  const indexClass = str(modelIndex?._class_name);
  const archs = strArray(config?.architectures);
  const archAndType = [modelType, className, ...archs].filter(Boolean);
  const chatTemplate = extractChatTemplate(tokConfig, chatTemplateFile);
  const hasChatTemplate = chatTemplateFile !== null || (tokConfig !== null && tokConfig.chat_template !== undefined);

  const nameTokens = splitNameTokens(repo.id);
  const leafLower = repo.id.slice(repo.id.lastIndexOf('/') + 1).toLowerCase();
  const baseNames = new Set(relpaths.map(baseName));
  const tags = new Set<RepoTag>();

  // ---- Tier 3: Packaging / Quantization Format tags ----
  const detectedFmt = detectFormat({
    repoId: repo.id,
    relpaths,
    quantizationConfig: config?.quantization_config ?? null,
  });
  const isMlx = detectedFmt === 'mlx' || card.libraryName === 'mlx' || card.tags.includes('mlx');
  const isOnnx = detectedFmt === 'onnx' || lowerPaths.some((p) => p.endsWith('.onnx')) || card.libraryName === 'onnx';
  if (isMlx) tags.add('mlx');
  if (isOnnx) tags.add('onnx');
  if (detectedFmt === 'exl2' || detectedFmt === 'exl3') tags.add('exl');
  if (detectedFmt === 'awq') tags.add('awq');
  if (detectedFmt === 'gptq') tags.add('gptq');
  if (detectedFmt === 'fp8') tags.add('fp8');
  if (detectedFmt === 'nvfp4-st') tags.add('nvfp4');
  if (detectedFmt === 'bnb') tags.add('bnb');

  // ---- Tier 1 & Tier 2: Core Capabilities & Specialized Sub-Types ----
  const isDiffusersOrDiffusion = kinds.includes('diffusers') || kinds.includes('diffusion');

  // 3D
  const is3d = (card.pipelineTag !== null && THREE_D_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, THREE_D_CARD_TAGS)
    || nameTokens.some((t) => THREE_D_NAME_TOKEN_RE.test(t));
  if (is3d) tags.add('3d');

  // Reranker (checked before embedding so bge-reranker is reranker, not embedding)
  const numLabels = config?.num_labels;
  const id2labelCount = isObj(config?.id2label) ? Object.keys(config.id2label).length : null;
  const isSeqClass = archs.some((a) => a.includes('ForSequenceClassification'));
  const isReranker = card.pipelineTag === 'text-ranking'
    || hasCardTag(card, RERANK_CARD_TAGS)
    || (isSeqClass && (numLabels === 1 || id2labelCount === 1 || leafLower.includes('rerank')))
    || leafLower.includes('rerank')
    || leafLower.includes('cross-encoder');
  if (isReranker) tags.add('reranker');

  // Embedding
  const hasEmbedFile = [...EMBED_FILES].some((f) => baseNames.has(f)) || lowerPaths.some((p) => p.startsWith('1_pooling/'));
  const isEmbedding = !isReranker && (
    hasEmbedFile
    || card.libraryName === 'sentence-transformers'
    || (card.pipelineTag !== null && EMBED_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, EMBED_CARD_TAGS)
    || archAndType.some((a) => EMBED_ARCH_RE.test(a))
    || nameTokens.some((t) => t.includes('embed'))
  );
  if (isEmbedding) tags.add('embedding');

  // Video Generation
  const isVideoGen = (card.pipelineTag !== null && VIDEO_GEN_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, VIDEO_GEN_PIPELINES)
    || (indexClass !== '' && VIDEO_CLASS_RE.test(indexClass))
    || ((isDiffusersOrDiffusion || kinds.includes('single-file') || kinds.includes('adapter')) && VIDEO_NAME_RE.test(leafLower));
  if (isVideoGen) tags.add('video-gen');

  // Audio / Speech
  const preprocIsAudio = preproc !== null && (
    typeof preproc.sampling_rate === 'number'
    || typeof preproc.n_mels === 'number'
    || AUDIO_FE_RE.test(str(preproc.feature_extractor_type))
  );
  const hasAudioConfig = isObj(config?.audio_config) || isObj(config?.audio_encoder);
  const isAudio = hasAudioConfig
    || preprocIsAudio
    || (card.pipelineTag !== null && AUDIO_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, AUDIO_CARD_TAGS)
    || archAndType.some((a) => AUDIO_ARCH_RE.test(a))
    || (indexClass !== '' && AUDIO_CLASS_RE.test(indexClass))
    || nameTokens.some((t) => AUDIO_NAME_TOKEN_RE.test(t));
  if (isAudio) tags.add('audio');

  // Computer Vision (non-LLM CV: detection, segmentation, depth, ControlNet, CLIP/SigLIP, upscalers)
  const isCv = !isDiffusersOrDiffusion && (
    (card.pipelineTag !== null && CV_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, CV_CARD_TAGS)
    || archAndType.some((a) => CV_ARCH_RE.test(a))
    || (indexClass !== '' && /ControlNet/i.test(indexClass))
    || nameTokens.some((t) => CV_NAME_TOKEN_RE.test(t))
  );
  if (isCv) tags.add('cv');

  // Image Generation
  const isImageGen = !isVideoGen && !isAudio && !is3d && !isCv && (
    (card.pipelineTag !== null && IMAGE_GEN_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, IMAGE_GEN_PIPELINES)
    || isDiffusersOrDiffusion
  );
  if (isImageGen) tags.add('image-gen');

  // Vision (VLM / Multimodal)
  const hasVisionConfig = isObj(config?.vision_config) || isObj(config?.visual)
    || typeof config?.vision_tower === 'string' || typeof config?.mm_vision_tower === 'string'
    || typeof config?.image_token_id === 'number' || typeof config?.image_token_index === 'number';
  const hasMmproj = files.some((f) => isMmproj(f.relpath));
  const hasImageProcWithText = (baseNames.has('image_processor_config.json') || baseNames.has('video_processor_config.json'))
    && isObj(config?.text_config);
  const isVision = !isImageGen && !isVideoGen && !isCv && (
    hasMmproj
    || hasVisionConfig
    || hasImageProcWithText
    || (card.pipelineTag !== null && VISION_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, VISION_CARD_TAGS)
    || archAndType.some((a) => VISION_ARCH_RE.test(a))
    || nameTokens.some((t) => VISION_NAME_TOKEN_RE.test(t))
  );
  if (isVision) tags.add('vision');

  // Omni (Any-to-Any: vision + audio, or explicit omni signals)
  const isOmni = (hasVisionConfig && hasAudioConfig)
    || (isVision && isAudio)
    || card.pipelineTag === 'any-to-any'
    || hasCardTag(card, OMNI_CARD_TAGS)
    || archAndType.some((a) => OMNI_ARCH_RE.test(a))
    || nameTokens.includes('omni');
  if (isOmni) tags.add('omni');

  // OCR / Document
  const isOcr = (card.pipelineTag !== null && OCR_PIPELINES.has(card.pipelineTag))
    || hasCardTag(card, OCR_CARD_TAGS)
    || archAndType.some((a) => OCR_ARCH_RE.test(a))
    || nameTokens.some((t) => OCR_NAME_TOKEN_RE.test(t));
  if (isOcr) tags.add('ocr');

  // Text / Chat (LLM)
  const nonTextPrimary = isEmbedding || isReranker || isImageGen || isVideoGen || isCv || is3d || (isAudio && !isOmni && !isVision);
  const hasCausalArch = archs.some((a) => CAUSAL_ARCH_RE.test(a));
  const hasCondGenArch = archs.some((a) => CONDGEN_ARCH_RE.test(a));
  const isLmKind = kinds.includes('gguf') || kinds.includes('transformers') || isMlx;
  const isText = !nonTextPrimary && (
    hasCausalArch
    || hasCondGenArch
    || hasChatTemplate
    || (card.pipelineTag !== null && TEXT_PIPELINES.has(card.pipelineTag))
    || isVision
    || isOmni
    || isLmKind
  );
  if (isText) tags.add('text');

  // Reasoning / Thinking
  const isReasoning = (chatTemplate !== '' && REASONING_TEMPLATE_RE.test(chatTemplate))
    || hasCardTag(card, REASONING_CARD_TAGS)
    || nameTokens.some((t) => REASONING_NAME_TOKEN_RE.test(t));
  if (isReasoning) tags.add('reasoning');

  // Code
  const isCode = hasCardTag(card, CODE_CARD_TAGS)
    || nameTokens.some((t) => CODE_NAME_TOKEN_RE.test(t));
  if (isCode) tags.add('code');

  // Tool calling
  const isToolUse = (chatTemplate !== '' && TOOL_TEMPLATE_RE.test(chatTemplate))
    || hasCardTag(card, TOOL_CARD_TAGS);
  if (isToolUse) tags.add('tool-use');

  return TAG_ORDER.filter((t) => tags.has(t));
}
