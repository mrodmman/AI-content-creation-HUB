import type { ModelCategory } from '../../shared/types';
import type {
  MediaProviderAdapter,
  ProviderModelMetadata,
  ProviderPredictionCreateInput,
  ProviderPredictionResult,
} from './types';

export interface DemoModelBlueprint {
  owner: string;
  name: string;
  displayName: string;
  description: string;
  category: ModelCategory;
  versionHash: string;
  isOfficial: boolean;
  isFavorite: boolean;
  estimatedCostUsd: number;
  pricingUnit: string;
  inputSchema: Record<string, unknown>;
}

export const DEMO_MODEL_CATALOG: DemoModelBlueprint[] = [
  {
    owner: 'black-forest-labs',
    name: 'flux-1.1-pro',
    displayName: 'FLUX 1.1 Pro (Demo)',
    description:
      '[DEMO MODEL] High-fidelity text-to-image model with strong prompt adherence, cinematic lighting, and flexible aspect ratios.',
    category: 'text-to-image',
    versionHash: 'mock-v1-flux11pro-80a09d66baa990429c2f5ae8a4306bf7',
    isOfficial: true,
    isFavorite: true,
    estimatedCostUsd: 0.04,
    pricingUnit: 'per_image',
    inputSchema: {
      components: {
        schemas: {
          Input: {
            type: 'object',
            required: ['prompt'],
            properties: {
              prompt: {
                type: 'string',
                title: 'Prompt',
                description: 'Detailed text description of the image to generate.',
                'x-order': 0,
              },
              aspect_ratio: {
                type: 'string',
                title: 'Aspect Ratio',
                description: 'Output framing ratio.',
                enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
                default: '1:1',
                'x-order': 1,
              },
              output_format: {
                type: 'string',
                title: 'Output Format',
                description: 'Encoded image file format.',
                enum: ['webp', 'png', 'jpg'],
                default: 'png',
                'x-order': 2,
              },
              output_quality: {
                type: 'integer',
                title: 'Output Quality',
                description: 'Compression quality from 1 to 100 (ignored for PNG).',
                minimum: 1,
                maximum: 100,
                default: 92,
                'x-order': 3,
              },
              num_outputs: {
                type: 'integer',
                title: 'Number of Images',
                description: 'How many variations to generate in this run.',
                minimum: 1,
                maximum: 4,
                default: 1,
                'x-order': 4,
              },
              seed: {
                type: 'integer',
                title: 'Seed',
                description: 'Optional deterministic seed for reproducible outputs.',
                'x-order': 5,
              },
              prompt_upsampling: {
                type: 'boolean',
                title: 'Prompt Upsampling',
                description: 'Automatically enrich short prompts for higher detail.',
                default: false,
                'x-order': 6,
              },
              image_prompt: {
                type: 'string',
                format: 'uri',
                title: 'Reference Image',
                description: 'Optional authorized visual reference image to guide composition.',
                'x-order': 7,
              },
            },
          },
        },
      },
    },
  },
  {
    owner: 'kraken-studio',
    name: 'flux-custom-lora',
    displayName: 'Custom Character LoRA (Demo)',
    description:
      '[DEMO MODEL] Example custom-trained Replicate Flux LoRA model demonstrating trigger word, LoRA weight scale, and guidance controls.',
    category: 'text-to-image',
    versionHash: 'mock-v1-customlora-4b92e1a0f8c31d776a0b9132e4f1c9a0',
    isOfficial: false,
    isFavorite: true,
    estimatedCostUsd: 0.032,
    pricingUnit: 'per_image',
    inputSchema: {
      components: {
        schemas: {
          Input: {
            type: 'object',
            required: ['prompt'],
            properties: {
              prompt: {
                type: 'string',
                title: 'Prompt',
                description: 'Include your character trigger word (e.g. KRAKEN_HOST) inside the prompt.',
                'x-order': 0,
              },
              aspect_ratio: {
                type: 'string',
                title: 'Aspect Ratio',
                enum: ['1:1', '4:5', '16:9', '9:16', '3:2'],
                default: '4:5',
                'x-order': 1,
              },
              lora_scale: {
                type: 'number',
                title: 'LoRA Scale',
                description: 'Strength of the custom trained LoRA weights.',
                minimum: 0,
                maximum: 2,
                default: 1.0,
                'x-order': 2,
              },
              guidance_scale: {
                type: 'number',
                title: 'Guidance Scale',
                description: 'Classifier-free guidance weight for prompt adherence.',
                minimum: 1,
                maximum: 10,
                default: 3.5,
                'x-order': 3,
              },
              num_inference_steps: {
                type: 'integer',
                title: 'Inference Steps',
                description: 'Number of denoising steps.',
                minimum: 10,
                maximum: 50,
                default: 28,
                'x-order': 4,
              },
              num_outputs: {
                type: 'integer',
                title: 'Outputs',
                minimum: 1,
                maximum: 4,
                default: 1,
                'x-order': 5,
              },
              seed: {
                type: 'integer',
                title: 'Seed',
                description: 'Random seed (leave blank for random).',
                'x-order': 6,
              },
              go_fast: {
                type: 'boolean',
                title: 'Fast FP8 Mode',
                description: 'Accelerate generation using quantized weights.',
                default: true,
                'x-order': 7,
              },
            },
          },
        },
      },
    },
  },
  {
    owner: 'black-forest-labs',
    name: 'flux-kontext-pro',
    displayName: 'FLUX Kontext Pro Edit (Demo)',
    description:
      '[DEMO MODEL] Instruction-guided image editing and style transformation using an authorized source image.',
    category: 'image-editing',
    versionHash: 'mock-v1-kontext-91aa38b7d4e20c115b8f6430a9d1c2e4',
    isOfficial: true,
    isFavorite: false,
    estimatedCostUsd: 0.04,
    pricingUnit: 'per_edit',
    inputSchema: {
      components: {
        schemas: {
          Input: {
            type: 'object',
            required: ['prompt', 'input_image'],
            properties: {
              input_image: {
                type: 'string',
                format: 'uri',
                title: 'Source Image',
                description: 'Authorized image to edit (upload or pick from Gallery).',
                'x-order': 0,
              },
              prompt: {
                type: 'string',
                title: 'Edit Instruction',
                description: 'Describe the exact visual edit to apply while preserving identity and layout.',
                'x-order': 1,
              },
              aspect_ratio: {
                type: 'string',
                title: 'Output Aspect Ratio',
                enum: ['match_input_image', '1:1', '16:9', '9:16', '4:3'],
                default: 'match_input_image',
                'x-order': 2,
              },
              output_format: {
                type: 'string',
                title: 'Output Format',
                enum: ['png', 'jpg', 'webp'],
                default: 'png',
                'x-order': 3,
              },
              seed: {
                type: 'integer',
                title: 'Seed',
                description: 'Optional deterministic seed.',
                'x-order': 4,
              },
            },
          },
        },
      },
    },
  },
  {
    owner: 'wan-video',
    name: 'wan-2.1-i2v-720p',
    displayName: 'Wan 2.1 Image-to-Video 720p (Demo)',
    description:
      '[DEMO MODEL] Cinematic image-to-video and text-to-video synthesis with dynamic motion and frame controls.',
    category: 'image-to-video',
    versionHash: 'mock-v1-wan21-6c44e9d2b1a83f0021c97b33a8e7f123',
    isOfficial: true,
    isFavorite: true,
    estimatedCostUsd: 0.28,
    pricingUnit: 'per_video',
    inputSchema: {
      components: {
        schemas: {
          Input: {
            type: 'object',
            required: ['prompt'],
            properties: {
              image: {
                type: 'string',
                format: 'uri',
                title: 'Starting Frame Image',
                description: 'Optional Gallery image or uploaded reference frame to animate.',
                'x-order': 0,
              },
              prompt: {
                type: 'string',
                title: 'Motion & Scene Prompt',
                description: 'Describe camera motion, subject movement, lighting, and atmosphere.',
                'x-order': 1,
              },
              resolution: {
                type: 'string',
                title: 'Resolution',
                enum: ['480p', '720p'],
                default: '720p',
                'x-order': 2,
              },
              duration: {
                type: 'integer',
                title: 'Duration (seconds)',
                minimum: 3,
                maximum: 10,
                default: 5,
                'x-order': 3,
              },
              frames_per_second: {
                type: 'integer',
                title: 'Frame Rate (FPS)',
                minimum: 12,
                maximum: 24,
                default: 16,
                'x-order': 4,
              },
              camera_fixed: {
                type: 'boolean',
                title: 'Lock Camera',
                description: 'Keep camera stationary while animating subjects.',
                default: false,
                'x-order': 5,
              },
              seed: {
                type: 'integer',
                title: 'Seed',
                description: 'Optional deterministic seed.',
                'x-order': 6,
              },
            },
          },
        },
      },
    },
  },
  {
    owner: 'nightmareai',
    name: 'real-esrgan',
    displayName: 'Real-ESRGAN 4x Upscaler (Demo)',
    description:
      '[DEMO MODEL] High-resolution upscaling with optional face restoration for finishing studio outputs.',
    category: 'upscaling',
    versionHash: 'mock-v1-esrgan-f121d640bd286e1fdc67f9799164c1d5',
    isOfficial: false,
    isFavorite: false,
    estimatedCostUsd: 0.008,
    pricingUnit: 'per_run',
    inputSchema: {
      components: {
        schemas: {
          Input: {
            type: 'object',
            required: ['image'],
            properties: {
              image: {
                type: 'string',
                format: 'uri',
                title: 'Input Image',
                description: 'Image to upscale.',
                'x-order': 0,
              },
              scale: {
                type: 'number',
                title: 'Scale Factor',
                minimum: 1,
                maximum: 4,
                default: 2,
                'x-order': 1,
              },
              face_enhance: {
                type: 'boolean',
                title: 'Face Enhancement',
                description: 'Apply GFPGAN restoration to faces.',
                default: false,
                'x-order': 2,
              },
            },
          },
        },
      },
    },
  },
];

// Generate a valid 1-second minimal MP4 container or real PNG binary for mock R2 assets
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

/**
 * Create a genuine, valid, high-aesthetic gradient PNG image in pure JS (no Canvas/Node needed)
 * so Demo Mode produces real PNG files in R2 that work cleanly in browsers and Telegram sendPhoto.
 */
export function generateDemoPngBytes(seedInput: string, width = 512, height = 512): Uint8Array {
  let hash = 2166136261;
  for (let i = 0; i < seedInput.length; i++) {
    hash ^= seedInput.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const h1 = ((hash >>> 0) % 360) / 360;
  const h2 = (((hash >>> 8) % 360) + 60) % 360 / 360;

  const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
  };

  const c1 = hslToRgb(h1, 0.72, 0.22);
  const c2 = hslToRgb(h2, 0.85, 0.48);
  const accent = hslToRgb((h1 + 0.55) % 1, 0.9, 0.65);

  const rowLen = 1 + width * 3;
  const raw = new Uint8Array(rowLen * height);
  const cx = width * (0.35 + ((hash & 0xff) / 255) * 0.3);
  const cy = height * (0.3 + (((hash >>> 8) & 0xff) / 255) * 0.35);
  const radius = Math.min(width, height) * 0.36;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowLen;
    raw[rowOffset] = 0; // filter none
    const ty = y / height;
    for (let x = 0; x < width; x++) {
      const tx = x / width;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const glow = Math.max(0, 1 - dist / (radius * 1.45));
      const orb = Math.max(0, 1 - Math.abs(dist - radius * 0.65) / (radius * 0.22));
      const mix = 0.5 * tx + 0.5 * ty;

      const r = Math.min(
        255,
        Math.round(c1[0] * (1 - mix) + c2[0] * mix + glow * 55 + orb * accent[0] * 0.45),
      );
      const g = Math.min(
        255,
        Math.round(c1[1] * (1 - mix) + c2[1] * mix + glow * 35 + orb * accent[1] * 0.45),
      );
      const b = Math.min(
        255,
        Math.round(c1[2] * (1 - mix) + c2[2] * mix + glow * 85 + orb * accent[2] * 0.55),
      );

      const px = rowOffset + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }

  // Uncompressed zlib blocks (RFC 1950 + stored DEFLATE blocks) — fast & zero deps in Workers
  const maxBlock = 65535;
  const numBlocks = Math.ceil(raw.length / maxBlock);
  const zlib = new Uint8Array(2 + raw.length + numBlocks * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let zPos = 2;
  let rPos = 0;
  for (let i = 0; i < numBlocks; i++) {
    const len = Math.min(maxBlock, raw.length - rPos);
    const isLast = i === numBlocks - 1 ? 1 : 0;
    zlib[zPos++] = isLast;
    zlib[zPos++] = len & 0xff;
    zlib[zPos++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlib[zPos++] = nlen & 0xff;
    zlib[zPos++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(rPos, rPos + len), zPos);
    zPos += len;
    rPos += len;
  }
  const adler = adler32(raw);
  const zView = new DataView(zlib.buffer);
  zView.setUint32(zPos, adler, false);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = pngChunk('IHDR', ihdr);
  const cIDAT = pngChunk('IDAT', zlib);
  const cIEND = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let offset = 0;
  out.set(sig, offset);
  offset += sig.length;
  out.set(cIHDR, offset);
  offset += cIHDR.length;
  out.set(cIDAT, offset);
  offset += cIDAT.length;
  out.set(cIEND, offset);
  return out;
}

export class MockReplicateProviderAdapter implements MediaProviderAdapter {
  readonly providerName = 'replicate';
  readonly isMock = true;

  async verifyConnection(): Promise<{ ok: boolean; accountLabel?: string; error?: string }> {
    return {
      ok: true,
      accountLabel: 'Demo Mode (Set REPLICATE_API_TOKEN for Live API)',
    };
  }

  async fetchModelMetadata(
    owner: string,
    name: string,
    versionHash?: string,
  ): Promise<ProviderModelMetadata> {
    const known = DEMO_MODEL_CATALOG.find(
      (m) => m.owner.toLowerCase() === owner.toLowerCase() && m.name.toLowerCase() === name.toLowerCase(),
    );

    if (known) {
      return {
        provider: 'replicate',
        owner: known.owner,
        name: known.name,
        identifier: `${known.owner}/${known.name}`,
        displayName: known.displayName,
        description: known.description,
        coverImageUrl: null,
        isOfficial: known.isOfficial,
        versionHash: versionHash || known.versionHash,
        cogVersion: '0.14.0-mock',
        inputSchema: known.inputSchema,
        outputSchema: { type: 'string', format: 'uri' },
        estimatedCostUsd: known.estimatedCostUsd,
        isMock: true,
      };
    }

    // Dynamic mock schema for arbitrary imported owner/name in demo mode
    const isVideo = /video|wan|kling|veo|luma|hailuo|i2v|t2v/i.test(`${owner}/${name}`);
    const displayName = `${name
      .split(/[-_]+/)
      .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
      .join(' ')} (Demo)`;

    return {
      provider: 'replicate',
      owner,
      name,
      identifier: `${owner}/${name}`,
      displayName,
      description: `[DEMO IMPORT] Simulated schema imported for ${owner}/${name}. Configure REPLICATE_API_TOKEN to fetch the live OpenAPI schema from Replicate.`,
      coverImageUrl: null,
      isOfficial: false,
      versionHash: versionHash || `mock-v1-${crypto.randomUUID().replace(/-/g, '')}`,
      cogVersion: '0.14.0-mock',
      inputSchema: isVideo
        ? DEMO_MODEL_CATALOG[3].inputSchema
        : DEMO_MODEL_CATALOG[0].inputSchema,
      outputSchema: { type: 'string', format: 'uri' },
      estimatedCostUsd: isVideo ? 0.25 : 0.035,
      isMock: true,
    };
  }

  async createPrediction(params: ProviderPredictionCreateInput): Promise<ProviderPredictionResult> {
    const id = `mock_pred_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const seed =
      typeof params.input.seed === 'number'
        ? Math.trunc(params.input.seed)
        : Math.floor(Math.random() * 9999999);

    return {
      id,
      status: 'starting',
      outputUrls: [],
      error: null,
      logs: `[DEMO MODE] Prediction ${id} queued for ${params.modelIdentifier} (seed: ${seed})`,
      predictTimeSec: null,
      totalTimeSec: null,
      seed,
      confirmedCostUsd: null,
      raw: { id, status: 'starting', mock: true },
    };
  }

  async getPrediction(predictionId: string): Promise<ProviderPredictionResult> {
    return {
      id: predictionId,
      status: 'succeeded',
      outputUrls: [`mock://generated/${predictionId}/0.png`],
      error: null,
      logs: `[DEMO MODE] Prediction ${predictionId} completed.`,
      predictTimeSec: 2.4,
      totalTimeSec: 3.1,
      seed: Math.floor(Math.random() * 9999999),
      confirmedCostUsd: null,
      raw: { id: predictionId, status: 'succeeded', mock: true },
    };
  }

  async cancelPrediction(predictionId: string): Promise<ProviderPredictionResult> {
    return {
      id: predictionId,
      status: 'canceled',
      outputUrls: [],
      error: null,
      logs: `[DEMO MODE] Prediction ${predictionId} canceled.`,
      predictTimeSec: null,
      totalTimeSec: null,
      seed: null,
      confirmedCostUsd: null,
      raw: { id: predictionId, status: 'canceled', mock: true },
    };
  }

  async uploadInputFile(_bytes: Uint8Array, _mimeType: string, filename: string): Promise<string> {
    return `mock://uploaded/${encodeURIComponent(filename)}`;
  }

  async getWebhookSigningSecret(): Promise<string | null> {
    return 'whsec_bW9ja193ZWJob29rX3NlY3JldF9mb3JfZGV2X3Rlc3Rz';
  }
}
