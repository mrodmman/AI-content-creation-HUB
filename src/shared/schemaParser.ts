import type { ModelCategory, ParsedInputSchema, ParsedSchemaField, SchemaFieldControl } from './types';

interface JsonSchemaNode {
  type?: string | string[];
  title?: string;
  description?: string;
  format?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  enum?: Array<string | number>;
  items?: JsonSchemaNode;
  allOf?: JsonSchemaNode[];
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  $ref?: string;
  'x-order'?: number;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
}

const PRIMARY_KEYS = new Set([
  'prompt',
  'image',
  'input_image',
  'start_image',
  'first_frame_image',
  'init_image',
  'mask',
  'reference_images',
  'image_input',
  'input_images',
]);

const COMMON_KEYS = new Set([
  'negative_prompt',
  'aspect_ratio',
  'width',
  'height',
  'num_outputs',
  'output_format',
  'output_quality',
  'duration',
  'resolution',
  'fps',
  'frames_per_second',
  'num_frames',
  'camera_fixed',
  'motion_bucket_id',
  'scale',
  'strength',
  'prompt_strength',
  'guidance',
  'guidance_scale',
  'num_inference_steps',
  'seed',
  'lora_scale',
  'extra_lora_scale',
  'megapixels',
  'go_fast',
]);

const OUTPUT_COUNT_KEYS = ['num_outputs', 'batch_size', 'n', 'num_images'];

function humanizeKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function resolveRef(
  ref: string,
  rootSchema: Record<string, unknown>,
): JsonSchemaNode | undefined {
  if (!ref.startsWith('#/')) return undefined;
  const parts = ref.slice(2).split('/');
  let current: unknown = rootSchema;
  for (const part of parts) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current && typeof current === 'object' ? (current as JsonSchemaNode) : undefined;
}

function flattenSchemaNode(
  node: JsonSchemaNode,
  rootSchema: Record<string, unknown>,
  depth = 0,
): JsonSchemaNode {
  if (depth > 6) return node;
  let merged: JsonSchemaNode = { ...node };

  if (merged.$ref) {
    const target = resolveRef(merged.$ref, rootSchema);
    if (target) {
      const resolvedTarget = flattenSchemaNode(target, rootSchema, depth + 1);
      merged = {
        ...resolvedTarget,
        ...merged,
        $ref: undefined,
      };
    }
  }

  if (Array.isArray(merged.allOf) && merged.allOf.length > 0) {
    for (const sub of merged.allOf) {
      const resolved = flattenSchemaNode(sub, rootSchema, depth + 1);
      merged = {
        ...resolved,
        ...merged,
        enum: merged.enum ?? resolved.enum,
        type: merged.type ?? resolved.type,
        format: merged.format ?? resolved.format,
        minimum: merged.minimum ?? resolved.minimum,
        maximum: merged.maximum ?? resolved.maximum,
        description: merged.description ?? resolved.description,
      };
    }
  }

  const union = merged.anyOf ?? merged.oneOf;
  if (Array.isArray(union) && union.length > 0) {
    const nonNull = union
      .map((sub) => flattenSchemaNode(sub, rootSchema, depth + 1))
      .filter((sub) => sub.type !== 'null');
    if (nonNull.length > 0) {
      const primary = nonNull[0];
      merged = {
        ...primary,
        ...merged,
        type: merged.type ?? primary.type,
        format: merged.format ?? primary.format,
        enum: merged.enum ?? primary.enum,
        items: merged.items ?? primary.items,
        minimum: merged.minimum ?? primary.minimum,
        maximum: merged.maximum ?? primary.maximum,
      };
    }
  }

  return merged;
}

function isFileLikeKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower === 'image' ||
    lower === 'mask' ||
    lower === 'video' ||
    lower === 'audio' ||
    lower.endsWith('_image') ||
    lower.endsWith('_images') ||
    lower.startsWith('image_') ||
    lower.includes('reference_image') ||
    lower.includes('input_image') ||
    lower.includes('init_image') ||
    lower.includes('last_frame') ||
    lower.includes('first_frame') ||
    lower.includes('start_image') ||
    lower.includes('end_image') ||
    lower.includes('face_image') ||
    lower.includes('control_image')
  );
}

function inferAcceptMime(key: string, description: string): string {
  const combined = `${key} ${description}`.toLowerCase();
  if (combined.includes('video') || combined.includes('mp4')) return 'video/*';
  if (combined.includes('audio') || combined.includes('wav') || combined.includes('mp3')) return 'audio/*';
  return 'image/*';
}

export function extractInputSchemaObject(openApiOrInputSchema: Record<string, unknown>): {
  inputSchema: JsonSchemaNode;
  rootSchema: Record<string, unknown>;
} {
  const components = openApiOrInputSchema.components as
    | { schemas?: Record<string, JsonSchemaNode> }
    | undefined;
  if (components?.schemas?.Input) {
    return {
      inputSchema: components.schemas.Input,
      rootSchema: openApiOrInputSchema,
    };
  }
  return {
    inputSchema: openApiOrInputSchema as JsonSchemaNode,
    rootSchema: openApiOrInputSchema,
  };
}

export function parseModelInputSchema(rawSchema: Record<string, unknown>): ParsedInputSchema {
  const { inputSchema, rootSchema } = extractInputSchemaObject(rawSchema ?? {});
  const properties = inputSchema.properties ?? {};
  const requiredSet = new Set(Array.isArray(inputSchema.required) ? inputSchema.required : []);

  const fields: ParsedSchemaField[] = [];
  const fileFieldKeys: string[] = [];
  let hasUnparsedComplexFields = false;

  const entries = Object.entries(properties);

  entries.forEach(([key, rawNode], index) => {
    const node = flattenSchemaNode(rawNode ?? {}, rootSchema);
    const rawType = Array.isArray(node.type)
      ? node.type.find((t) => t !== 'null') ?? 'string'
      : node.type ?? (node.enum ? 'string' : 'string');

    const title = node.title?.trim() || humanizeKey(key);
    const description = node.description?.trim() || '';
    const required = requiredSet.has(key);
    const order = typeof node['x-order'] === 'number' ? node['x-order'] : 100 + index;

    let control: SchemaFieldControl = 'text';
    let accept: string | undefined;
    let step: number | undefined;
    const isInteger = rawType === 'integer';

    const resolvedItems = node.items ? flattenSchemaNode(node.items, rootSchema) : undefined;
    const isUriFile =
      rawType === 'string' &&
      (node.format === 'uri' || isFileLikeKey(key));
    const isUriArray =
      rawType === 'array' &&
      (resolvedItems?.format === 'uri' || isFileLikeKey(key));

    if (isUriArray) {
      control = 'file-array';
      accept = inferAcceptMime(key, description);
      fileFieldKeys.push(key);
    } else if (isUriFile && !key.toLowerCase().includes('lora') && !key.toLowerCase().includes('weights')) {
      control = 'file';
      accept = inferAcceptMime(key, description);
      fileFieldKeys.push(key);
    } else if (Array.isArray(node.enum) && node.enum.length > 0) {
      control = 'select';
    } else if (rawType === 'boolean') {
      control = 'boolean';
    } else if (rawType === 'integer' || rawType === 'number') {
      const hasBounds = typeof node.minimum === 'number' && typeof node.maximum === 'number';
      const range = hasBounds ? (node.maximum as number) - (node.minimum as number) : 0;
      if (hasBounds && range > 0 && range <= 200 && key !== 'seed' && key !== 'width' && key !== 'height') {
        control = 'slider';
      } else {
        control = 'number';
      }
      step = isInteger ? 1 : range > 0 && range <= 2 ? 0.05 : 0.1;
    } else if (rawType === 'object' || rawType === 'array') {
      control = 'json';
      hasUnparsedComplexFields = true;
    } else if (
      key === 'prompt' ||
      key === 'negative_prompt' ||
      key.includes('prompt') ||
      key.includes('caption') ||
      key.includes('lyrics')
    ) {
      control = 'textarea';
    } else {
      control = 'text';
    }

    let group: 'primary' | 'common' | 'advanced' = 'advanced';
    if (PRIMARY_KEYS.has(key) || (required && (control === 'textarea' || control === 'file' || control === 'file-array'))) {
      group = 'primary';
    } else if (COMMON_KEYS.has(key) || required) {
      group = 'common';
    }

    fields.push({
      key,
      title,
      description,
      control,
      rawType,
      format: node.format,
      required,
      defaultValue: node.default,
      minimum: typeof node.minimum === 'number' ? node.minimum : undefined,
      maximum: typeof node.maximum === 'number' ? node.maximum : undefined,
      step,
      enumOptions: Array.isArray(node.enum) ? node.enum : undefined,
      accept,
      order,
      group,
      isInteger,
    });
  });

  fields.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));

  const outputCountKey = OUTPUT_COUNT_KEYS.find((candidate) =>
    fields.some((f) => f.key === candidate),
  );

  return {
    fields,
    primaryFields: fields.filter((f) => f.group === 'primary'),
    commonFields: fields.filter((f) => f.group === 'common'),
    advancedFields: fields.filter((f) => f.group === 'advanced'),
    hasUnparsedComplexFields,
    supportsOutputCount: Boolean(outputCountKey),
    outputCountKey,
    fileFieldKeys,
    rawSchema,
  };
}

export function extractDefaultParamsFromSchema(rawSchema: Record<string, unknown>): Record<string, unknown> {
  const parsed = parseModelInputSchema(rawSchema);
  const defaults: Record<string, unknown> = {};
  for (const field of parsed.fields) {
    if (field.defaultValue !== undefined) {
      defaults[field.key] = field.defaultValue;
    }
  }
  return defaults;
}

export function inferModelCategory(
  identifier: string,
  description: string,
  rawSchema: Record<string, unknown>,
): ModelCategory {
  const parsed = parseModelInputSchema(rawSchema);
  const text = `${identifier} ${description}`.toLowerCase();
  const hasImageInput = parsed.fileFieldKeys.some(
    (k) => k.toLowerCase().includes('image') || k.toLowerCase().includes('frame'),
  );
  const hasMaskInput = parsed.fields.some((f) => f.key.toLowerCase().includes('mask'));
  const hasVideoHint =
    text.includes('video') ||
    text.includes('kling') ||
    text.includes('wan') ||
    text.includes('veo') ||
    text.includes('hailuo') ||
    text.includes('minimax') ||
    text.includes('luma') ||
    text.includes('runway') ||
    text.includes('i2v') ||
    text.includes('t2v') ||
    parsed.fields.some((f) => f.key === 'fps' || f.key === 'duration' || f.key === 'num_frames');

  if (text.includes('upscal') || text.includes('esrgan') || text.includes('super-resolution')) {
    return 'upscaling';
  }
  if (text.includes('audio') || text.includes('music') || text.includes('speech') || text.includes('tts')) {
    return 'audio';
  }
  if (hasVideoHint) {
    const requiredFile = parsed.fields.some(
      (f) => (f.control === 'file' || f.control === 'file-array') && f.required,
    );
    if (requiredFile || text.includes('i2v') || text.includes('image-to-video')) {
      return 'image-to-video';
    }
    return hasImageInput ? 'image-to-video' : 'text-to-video';
  }
  if (hasMaskInput || text.includes('inpaint') || text.includes('kontext') || text.includes('edit')) {
    return 'image-editing';
  }
  if (hasImageInput && (text.includes('img2img') || text.includes('image-to-image'))) {
    return 'image-to-image';
  }
  if (parsed.fields.some((f) => f.key === 'prompt')) {
    return 'text-to-image';
  }
  return 'other';
}

export function parseReplicateModelIdentifier(rawInput: string): {
  owner: string;
  name: string;
  version?: string;
  identifier: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let pathPart = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (!/(^|\.)replicate\.com$/i.test(url.hostname)) {
        return null;
      }
      pathPart = url.pathname.replace(/^\/+|\/+$/g, '');
      const segments = pathPart.split('/');
      if (segments.length >= 4 && segments[2] === 'versions') {
        pathPart = `${segments[0]}/${segments[1]}:${segments[3]}`;
      } else if (segments.length >= 2) {
        pathPart = `${segments[0]}/${segments[1]}`;
      }
    } catch {
      return null;
    }
  }

  pathPart = pathPart.replace(/^\/+|\/+$/g, '');
  const [ownerAndName, version] = pathPart.split(':');
  const match = /^([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)$/.exec(ownerAndName ?? '');
  if (!match) return null;

  const owner = match[1];
  const name = match[2];
  if (version && !/^[a-fA-F0-9]{16,128}$/.test(version)) {
    return null;
  }

  return {
    owner,
    name,
    version,
    identifier: `${owner}/${name}`,
  };
}
