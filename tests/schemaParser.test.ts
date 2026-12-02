import { describe, expect, it } from 'vitest';
import {
  extractDefaultParamsFromSchema,
  inferModelCategory,
  parseModelInputSchema,
  parseReplicateModelIdentifier,
} from '../src/shared/schemaParser';

describe('parseReplicateModelIdentifier', () => {
  it('parses standard owner/name identifiers', () => {
    expect(parseReplicateModelIdentifier('black-forest-labs/flux-1.1-pro')).toEqual({
      owner: 'black-forest-labs',
      name: 'flux-1.1-pro',
      version: undefined,
      identifier: 'black-forest-labs/flux-1.1-pro',
    });
  });

  it('parses owner/name:version identifiers', () => {
    const version = 'a'.repeat(64);
    expect(parseReplicateModelIdentifier(`owner-1/my_lora:${version}`)).toEqual({
      owner: 'owner-1',
      name: 'my_lora',
      version,
      identifier: 'owner-1/my_lora',
    });
  });

  it('parses official replicate.com model and version URLs', () => {
    const version = 'b'.repeat(64);
    expect(
      parseReplicateModelIdentifier('https://replicate.com/black-forest-labs/flux-dev'),
    ).toEqual({
      owner: 'black-forest-labs',
      name: 'flux-dev',
      version: undefined,
      identifier: 'black-forest-labs/flux-dev',
    });

    expect(
      parseReplicateModelIdentifier(
        `https://replicate.com/owner/custom-lora/versions/${version}`,
      ),
    ).toEqual({
      owner: 'owner',
      name: 'custom-lora',
      version,
      identifier: 'owner/custom-lora',
    });
  });

  it('rejects non-Replicate URLs and malformed identifiers', () => {
    expect(parseReplicateModelIdentifier('https://evil.example.com/a/b')).toBeNull();
    expect(parseReplicateModelIdentifier('not-a-model')).toBeNull();
    expect(parseReplicateModelIdentifier('owner/model:not-hex!')).toBeNull();
  });
});

describe('parseModelInputSchema', () => {
  it('resolves $ref, allOf, sliders, enums, booleans, file inputs, and complex JSON fields', () => {
    const openApiSchema = {
      components: {
        schemas: {
          aspect_ratio: {
            type: 'string',
            enum: ['1:1', '16:9', '9:16'],
          },
          Input: {
            type: 'object',
            required: ['prompt', 'input_image'],
            properties: {
              prompt: {
                type: 'string',
                title: 'Prompt',
                'x-order': 0,
              },
              input_image: {
                type: 'string',
                format: 'uri',
                'x-order': 1,
              },
              reference_images: {
                type: 'array',
                items: { type: 'string', format: 'uri' },
                'x-order': 2,
              },
              aspect_ratio: {
                allOf: [{ $ref: '#/components/schemas/aspect_ratio' }],
                default: '16:9',
                'x-order': 3,
              },
              guidance_scale: {
                type: 'number',
                minimum: 1,
                maximum: 10,
                default: 3.5,
                'x-order': 4,
              },
              go_fast: {
                type: 'boolean',
                default: true,
                'x-order': 5,
              },
              num_outputs: {
                type: 'integer',
                minimum: 1,
                maximum: 4,
                default: 1,
                'x-order': 6,
              },
              advanced_config: {
                type: 'object',
                'x-order': 7,
              },
            },
          },
        },
      },
    };

    const parsed = parseModelInputSchema(openApiSchema);
    expect(parsed.fields.map((f) => f.key)).toEqual([
      'prompt',
      'input_image',
      'reference_images',
      'aspect_ratio',
      'guidance_scale',
      'go_fast',
      'num_outputs',
      'advanced_config',
    ]);

    const byKey = Object.fromEntries(parsed.fields.map((f) => [f.key, f]));
    expect(byKey.prompt.control).toBe('textarea');
    expect(byKey.prompt.required).toBe(true);
    expect(byKey.input_image.control).toBe('file');
    expect(byKey.reference_images.control).toBe('file-array');
    expect(byKey.aspect_ratio.control).toBe('select');
    expect(byKey.aspect_ratio.enumOptions).toEqual(['1:1', '16:9', '9:16']);
    expect(byKey.guidance_scale.control).toBe('slider');
    expect(byKey.go_fast.control).toBe('boolean');
    expect(byKey.advanced_config.control).toBe('json');
    expect(parsed.hasUnparsedComplexFields).toBe(true);
    expect(parsed.supportsOutputCount).toBe(true);
    expect(parsed.outputCountKey).toBe('num_outputs');
    expect(parsed.fileFieldKeys).toEqual(['input_image', 'reference_images']);

    const defaults = extractDefaultParamsFromSchema(openApiSchema);
    expect(defaults).toEqual({
      aspect_ratio: '16:9',
      guidance_scale: 3.5,
      go_fast: true,
      num_outputs: 1,
    });
  });

  it('infers categories accurately from schema & metadata', () => {
    expect(
      inferModelCategory('wan-video/wan-2.1-i2v', 'Video generator', {
        components: {
          schemas: {
            Input: {
              required: ['image', 'prompt'],
              properties: {
                image: { type: 'string', format: 'uri' },
                prompt: { type: 'string' },
                duration: { type: 'integer' },
              },
            },
          },
        },
      }),
    ).toBe('image-to-video');

    expect(
      inferModelCategory('nightmareai/real-esrgan', 'Image upscaling model', {}),
    ).toBe('upscaling');
  });
});
