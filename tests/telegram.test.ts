import { describe, expect, it } from 'vitest';
import {
  buildTelegramCaption,
  chooseTelegramMethodForAsset,
  TELEGRAM_CAPTION_MAX_CHARS,
  TELEGRAM_MEDIA_MAX_BYTES,
  TELEGRAM_PHOTO_MAX_BYTES,
} from '../src/worker/services/telegram';
import { DEFAULT_TELEGRAM_SETTINGS } from '../src/worker/services/settings';

describe('Telegram Bot API delivery rules', () => {
  it('chooses sendPhoto for <=10MB images, sendDocument for >10MB images, sendVideo for <=50MB MP4, and oversized for >50MB', () => {
    expect(
      chooseTelegramMethodForAsset({
        mediaType: 'image',
        mimeType: 'image/png',
        fileSizeBytes: 2 * 1024 * 1024,
      }),
    ).toBe('sendPhoto');

    expect(
      chooseTelegramMethodForAsset({
        mediaType: 'image',
        mimeType: 'image/png',
        fileSizeBytes: TELEGRAM_PHOTO_MAX_BYTES + 1,
      }),
    ).toBe('sendDocument');

    expect(
      chooseTelegramMethodForAsset({
        mediaType: 'video',
        mimeType: 'video/mp4',
        fileSizeBytes: 20 * 1024 * 1024,
      }),
    ).toBe('sendVideo');

    expect(
      chooseTelegramMethodForAsset({
        mediaType: 'video',
        mimeType: 'video/mp4',
        fileSizeBytes: TELEGRAM_MEDIA_MAX_BYTES + 1,
      }),
    ).toBe('oversized');
  });

  it('omits prompt from caption by default and includes prompt only when explicitly enabled', () => {
    const baseMeta = {
      jobId: 'job-1234',
      modelDisplayName: 'FLUX 1.1 Pro',
      completedAt: '2026-12-01T18:00:00.000Z',
      seed: 42,
      costUsd: 0.04,
      costIsConfirmed: false,
      prompt: 'Secret private prompt <script>alert(1)</script>',
    };

    const defaultCaption = buildTelegramCaption(baseMeta, DEFAULT_TELEGRAM_SETTINGS);
    expect(defaultCaption).toContain('FLUX 1.1 Pro');
    expect(defaultCaption).toContain('job-1234');
    expect(defaultCaption).toContain('42');
    expect(defaultCaption).not.toContain('Secret private prompt');

    const withPrompt = buildTelegramCaption(baseMeta, {
      ...DEFAULT_TELEGRAM_SETTINGS,
      includePrompt: true,
    });
    expect(withPrompt).toContain('Secret private prompt');
    expect(withPrompt).not.toContain('<script>');
    expect(withPrompt).toContain('&lt;script&gt;');
  });

  it('enforces Telegram 1024-character caption limit cleanly', () => {
    const hugePrompt = 'A'.repeat(2500);
    const caption = buildTelegramCaption(
      {
        jobId: 'job-9999',
        modelDisplayName: 'FLUX',
        completedAt: '2026-12-01T18:00:00.000Z',
        seed: null,
        costUsd: null,
        costIsConfirmed: false,
        prompt: hugePrompt,
      },
      { ...DEFAULT_TELEGRAM_SETTINGS, includePrompt: true },
    );
    expect(caption.length).toBeLessThanOrEqual(TELEGRAM_CAPTION_MAX_CHARS);
  });
});
