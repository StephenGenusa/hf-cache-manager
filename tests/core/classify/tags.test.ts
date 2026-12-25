import { describe, expect, it } from 'vitest';
import { classifyRepo, detectKinds } from '../../../src/core/classify/classify';
import { detectTags } from '../../../src/core/classify/tags';
import { scanHub } from '../../../src/core/scan/scanner';
import type { Repo, RepoTag, RepoType } from '../../../src/core/types';
import { useCanaries } from '../../helpers/canary';
import { hubBuilder } from '../../helpers/hub-builder';

useCanaries();

async function scanOne(id: string, files: Record<string, string | number>, type: RepoType = 'model'): Promise<Repo> {
  const hb = await hubBuilder();
  const rb = hb.repo(id, type);
  await rb.files('c1', files);
  await rb.main('c1');
  const m = await scanHub(hb.hub);
  const r = m.repos.find((x) => x.id === id);
  if (!r) throw new Error('no repo');
  return r;
}

const CARD = (front: string): string => `---\n${front}\n---\n# Card\n`;
const tagsOf = async (id: string, files: Record<string, string | number>, type: RepoType = 'model'): Promise<RepoTag[]> => {
  const repo = await scanOne(id, files, type);
  return detectTags(repo, detectKinds(repo));
};

describe('detectTags — Tier 1 (Core Capabilities)', () => {
  it.each<[string, string, Record<string, string | number>, RepoTag[]]>([
    ['GGUF with mmproj is vision + text', 'unsloth/Qwen3.6-27B-GGUF', {
      'Qwen3.6-27B-Q4_K_M.gguf': 500, 'mmproj-F16.gguf': 90,
    }, ['vision', 'text']],
    ['transformers with vision_config is vision + text', 'Qwen/Qwen2.5-VL-7B-Instruct', {
      'config.json': JSON.stringify({ model_type: 'qwen2_5_vl', architectures: ['Qwen2_5_VLForConditionalGeneration'], vision_config: { depth: 32 } }),
      'model.safetensors': 400,
    }, ['vision', 'text']],
    ['GGUF named VL without mmproj still detects vision + text', 'bartowski/Llama-3.2-11B-Vision-Instruct-GGUF', {
      'Llama-3.2-11B-Vision-Instruct-Q4_K_M.gguf': 500,
    }, ['vision', 'text']],
    ['text-only Gemma 3 1B (gemma3_text, no vision_config) is text only, not vision', 'google/gemma-3-1b-it', {
      'config.json': JSON.stringify({ model_type: 'gemma3_text', architectures: ['Gemma3ForCausalLM'] }),
      'model.safetensors': 400,
    }, ['text']],
    ['plain GGUF LLM is text', 'bartowski/Llama-3.1-8B-Instruct-GGUF', {
      'Llama-3.1-8B-Instruct-Q4_K_M.gguf': 500,
    }, ['text']],
    ['sentence-transformers embedding via modules.json', 'BAAI/bge-m3', {
      'config.json': JSON.stringify({ model_type: 'xlm-roberta', architectures: ['XLMRobertaModel'] }),
      'modules.json': '[]',
      'model.safetensors': 200,
    }, ['embedding']],
    ['embedding via README pipeline_tag feature-extraction', 'intfloat/e5-large-v2', {
      'config.json': JSON.stringify({ model_type: 'bert', architectures: ['BertModel'] }),
      'README.md': CARD('pipeline_tag: feature-extraction\nlibrary_name: sentence-transformers'),
      'model.safetensors': 200,
    }, ['embedding']],
    ['GGUF embedding via repo name', 'nomic-ai/nomic-embed-text-v1.5-GGUF', {
      'nomic-embed-text-v1.5.Q8_0.gguf': 200,
    }, ['embedding']],
    ['reranker via ForSequenceClassification num_labels=1', 'BAAI/bge-reranker-v2-m3', {
      'config.json': JSON.stringify({ model_type: 'xlm-roberta', architectures: ['XLMRobertaForSequenceClassification'], num_labels: 1 }),
      'model.safetensors': 200,
    }, ['reranker']],
    ['reranker via README pipeline_tag text-ranking', 'jinaai/jina-reranker-v2', {
      'config.json': '{}',
      'README.md': CARD('pipeline_tag: text-ranking'),
      'model.safetensors': 200,
    }, ['reranker']],
    ['diffusers image pipeline is image-gen', 'black-forest-labs/FLUX.1-dev', {
      'model_index.json': JSON.stringify({ _class_name: 'FluxPipeline', transformer: ['diffusers', 'FluxTransformer2DModel'] }),
      'transformer/config.json': '{}',
      'transformer/diffusion_pytorch_model.safetensors': 400,
    }, ['image-gen']],
    ['diffusers video pipeline is video-gen (not image-gen)', 'Wan-AI/Wan2.1-T2V-14B-Diffusers', {
      'model_index.json': JSON.stringify({ _class_name: 'WanPipeline', transformer: ['diffusers', 'WanTransformer3DModel'] }),
      'transformer/config.json': '{}',
      'transformer/diffusion_pytorch_model.safetensors': 400,
    }, ['video-gen']],
    ['single-file / diffusion video repo via README pipeline_tag', 'Lightricks/LTX-Video', {
      'README.md': CARD('pipeline_tag: text-to-video'),
      'ltx-video-2b.safetensors': 400,
    }, ['video-gen']],
    ['Whisper ASR model is audio', 'openai/whisper-large-v3', {
      'config.json': JSON.stringify({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'] }),
      'preprocessor_config.json': JSON.stringify({ sampling_rate: 16000, n_mels: 128 }),
      'model.safetensors': 400,
    }, ['audio']],
    ['TTS model via README pipeline_tag text-to-speech', 'hexgrad/Kokoro-82M', {
      'README.md': CARD('pipeline_tag: text-to-speech'),
      'kokoro-v1_0.pth': 200,
    }, ['audio']],
    ['Audio generation diffusers pipeline is audio (not image-gen)', 'ACE-Step/ACE-Step-v1-3.5B', {
      'model_index.json': JSON.stringify({ _class_name: 'ACEStepPipeline' }),
      'README.md': CARD('pipeline_tag: text-to-audio'),
      'transformer/model.safetensors': 400,
    }, ['audio']],
  ])('%s', async (_name, id, files, expected) => {
    expect(await tagsOf(id, files)).toEqual(expected);
  });
});

describe('detectTags — Tier 2 (Specialized / Task Sub-Types)', () => {
  it.each<[string, string, Record<string, string | number>, RepoTag[]]>([
    ['reasoning via <think> in chat_template.jinja', 'org/Custom-7B', {
      'config.json': JSON.stringify({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'] }),
      'chat_template.jinja': '{% if enable_thinking %}<think>\n{% endif %}',
      'model.safetensors': 400,
    }, ['text', 'reasoning']],
    ['reasoning via DeepSeek-R1 name token on GGUF', 'unsloth/DeepSeek-R1-Distill-Qwen-32B-GGUF', {
      'DeepSeek-R1-Distill-Qwen-32B-Q4_K_M.gguf': 500,
    }, ['text', 'reasoning']],
    ['code via repo name token', 'Qwen/Qwen2.5-Coder-32B-Instruct', {
      'config.json': JSON.stringify({ model_type: 'qwen2', architectures: ['Qwen2ForCausalLM'] }),
      'model.safetensors': 400,
    }, ['text', 'code']],
    ['code via README tag', 'mistralai/Devstral-Small-2505', {
      'config.json': JSON.stringify({ model_type: 'mistral', architectures: ['MistralForCausalLM'] }),
      'README.md': CARD('pipeline_tag: text-generation\ntags: [code]'),
      'model.safetensors': 400,
    }, ['text', 'code']],
    ['OCR model via architecture and name', 'stepfun-ai/GOT-OCR2_0', {
      'config.json': JSON.stringify({ model_type: 'got_ocr2', architectures: ['GOTQwenForCausalLM'], vision_config: {} }),
      'model.safetensors': 400,
    }, ['vision', 'text', 'ocr']],
    ['OCR via README document-question-answering', 'allenai/olmOCR-7B', {
      'README.md': CARD('pipeline_tag: document-question-answering\ntags: [ocr]'),
      'config.json': JSON.stringify({ model_type: 'qwen2_vl', vision_config: {} }),
      'model.safetensors': 400,
    }, ['vision', 'text', 'ocr']],
    ['Omni model with both vision_config and audio_config', 'Qwen/Qwen2.5-Omni-7B', {
      'config.json': JSON.stringify({ model_type: 'qwen2_5_omni', vision_config: {}, audio_config: {} }),
      'model.safetensors': 400,
    }, ['vision', 'text', 'audio', 'omni']],
    ['Computer Vision model (object detection / SAM / CLIP)', 'facebook/sam2-hiera-large', {
      'config.json': JSON.stringify({ model_type: 'sam2', architectures: ['Sam2Model'] }),
      'README.md': CARD('pipeline_tag: mask-generation'),
      'model.safetensors': 200,
    }, ['cv']],
    ['ControlNet component is cv', 'lllyasviel/sd-controlnet-canny', {
      'config.json': JSON.stringify({ _class_name: 'ControlNetModel' }),
      'diffusion_pytorch_model.safetensors': 200,
    }, ['cv']],
    ['3D model via README pipeline_tag image-to-3d', 'tencent/Hunyuan3D-2', {
      'README.md': CARD('pipeline_tag: image-to-3d'),
      'model.safetensors': 200,
    }, ['3d']],
    ['tool-use via chat_template tools block in tokenizer_config.json', 'Qwen/Qwen3-32B', {
      'config.json': JSON.stringify({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'] }),
      'tokenizer_config.json': JSON.stringify({ chat_template: '{%- if tools %}<tools>{{ tools }}</tools>{%- endif %}' }),
      'model.safetensors': 400,
    }, ['text', 'tool-use']],
  ])('%s', async (_name, id, files, expected) => {
    expect(await tagsOf(id, files)).toEqual(expected);
  });
});

describe('detectTags — Tier 3 (Packaging / Quantization Formats)', () => {
  it.each<[string, string, Record<string, string | number>, RepoTag[]]>([
    ['MLX via mlx-community org', 'mlx-community/Qwen3-8B-4bit', {
      'config.json': JSON.stringify({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'], quantization: { bits: 4, group_size: 64 } }),
      'model.safetensors': 400,
    }, ['text', 'mlx']],
    ['MLX via README library_name', 'org/MyModel-4bit', {
      'config.json': JSON.stringify({ model_type: 'llama', architectures: ['LlamaForCausalLM'] }),
      'README.md': CARD('library_name: mlx'),
      'model.safetensors': 400,
    }, ['text', 'mlx']],
    ['ONNX repo with .onnx files', 'onnx-community/Kokoro-82M-v1.0-ONNX', {
      'config.json': '{}',
      'onnx/model.onnx': 300,
    }, ['audio', 'onnx']],
    ['EXL3 quantized repo', 'turboderp/Llama-3.3-70B-Instruct-exl3', {
      'config.json': JSON.stringify({ model_type: 'llama', architectures: ['LlamaForCausalLM'], quantization_config: { quant_method: 'exl3' } }),
      'model.safetensors': 400,
    }, ['text', 'exl']],
    ['EXL2 quantized repo by name', 'bartowski/Mistral-Small-24B-exl2', {
      'config.json': JSON.stringify({ model_type: 'mistral', architectures: ['MistralForCausalLM'] }),
      'model.safetensors': 400,
    }, ['text', 'exl']],
    ['AWQ via quantization_config', 'casperhansen/llama-3-8b-instruct-awq', {
      'config.json': JSON.stringify({ model_type: 'llama', architectures: ['LlamaForCausalLM'], quantization_config: { quant_method: 'awq' } }),
      'model.safetensors': 400,
    }, ['text', 'awq']],
    ['GPTQ via quantization_config', 'TheBloke/Mistral-7B-GPTQ', {
      'config.json': JSON.stringify({ model_type: 'mistral', architectures: ['MistralForCausalLM'], quantization_config: { quant_method: 'gptq' } }),
      'model.safetensors': 400,
    }, ['text', 'gptq']],
    ['FP8 via quantization_config', 'RedHatAI/Qwen3-32B-FP8-dynamic', {
      'config.json': JSON.stringify({ model_type: 'qwen3', architectures: ['Qwen3ForCausalLM'], quantization_config: { quant_method: 'fp8' } }),
      'model.safetensors': 400,
    }, ['text', 'fp8']],
    ['NVFP4 via modelopt config', 'nvidia/Llama-3.3-70B-Instruct-NVFP4', {
      'config.json': JSON.stringify({ model_type: 'llama', architectures: ['LlamaForCausalLM'], quantization_config: { quant_method: 'modelopt', quant_algo: 'NVFP4' } }),
      'model.safetensors': 400,
    }, ['text', 'nvfp4']],
    ['BitsAndBytes via quantization_config', 'unsloth/Llama-3-8B-bnb-4bit', {
      'config.json': JSON.stringify({ model_type: 'llama', architectures: ['LlamaForCausalLM'], quantization_config: { quant_method: 'bitsandbytes' } }),
      'model.safetensors': 400,
    }, ['text', 'bnb']],
  ])('%s', async (_name, id, files, expected) => {
    expect(await tagsOf(id, files)).toEqual(expected);
  });
});

describe('detectTags — edge cases & classifyRepo integration', () => {
  it('returns empty tags for datasets and spaces', async () => {
    expect(await tagsOf('HuggingFaceFW/fineweb-vision-code', { 'data/000.parquet': 10 }, 'dataset')).toEqual([]);
    expect(await tagsOf('org/whisper-demo', { 'app.py': 'x' }, 'space')).toEqual([]);
  });

  it('handles corrupt JSON and unreadable files gracefully without throwing', async () => {
    const tf = await scanOne('org/corrupt-tf', {
      'config.json': '{not valid json',
      'tokenizer_config.json': '[[[',
      'model.safetensors': 400,
    });
    expect(() => detectTags(tf, detectKinds(tf))).not.toThrow();
    expect(detectTags(tf, detectKinds(tf), () => null)).toEqual(['text']);

    const diff = await scanOne('org/corrupt-diff', {
      'model_index.json': 'bad',
      'transformer/model.safetensors': 400,
    });
    expect(() => detectTags(diff, detectKinds(diff))).not.toThrow();
    expect(detectTags(diff, detectKinds(diff), () => null)).toEqual(['image-gen']);
  });

  it('ignores non-current snapshot files when detecting tags', async () => {
    const hb = await hubBuilder();
    const rb = hb.repo('o/changed');
    await rb.files('c1', { 'm-Q4_K_M.gguf': 100, 'mmproj-F16.gguf': 50 });
    await rb.files('c2', { 'm-Q4_K_M.gguf': 100 });
    await rb.main('c2');
    const repo = (await scanHub(hb.hub)).repos[0]!;
    expect(detectTags(repo, detectKinds(repo))).toEqual(['text']);
  });

  it('classifyRepo attaches tags in canonical order', async () => {
    const repo = await scanOne('mlx-community/Qwen2.5-VL-7B-Thinking-4bit', {
      'config.json': JSON.stringify({ model_type: 'qwen2_5_vl', vision_config: {} }),
      'model.safetensors': 400,
    });
    const view = classifyRepo(repo);
    expect(view.tags).toEqual(['vision', 'text', 'reasoning', 'mlx']);
  });
});
