import { describe, expect, it } from 'vitest';
import { detectMagicMime, validateUploadedFile } from '../src/worker/lib/security';
import { generateDemoPngBytes } from '../src/worker/providers/mock';

describe('generateDemoPngBytes', () => {
  it('generates a structurally valid PNG passing magic-byte validation', () => {
    const png = generateDemoPngBytes('kraken-test-seed', 64, 64);
    expect(png.byteLength).toBeGreaterThan(100);
    expect(detectMagicMime(png)).toBe('image/png');

    const validation = validateUploadedFile(png, 'image/png', 'demo.png');
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.mimeType).toBe('image/png');
      expect(validation.mediaType).toBe('image');
    }
  });
});
