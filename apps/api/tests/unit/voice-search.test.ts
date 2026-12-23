import { VOICE_MAX_BYTES } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { isVoiceWav } from '../../src/modules/search/voice-search.service';

function wav(samples: number, change: (b: Buffer) => void = () => undefined): Buffer {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0);
  b.write('WAVEfmt ', 8);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16_000, 24);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  change(b);
  return b;
}

describe('the recording of a voice search (ADR 0086)', () => {
  it('accepts only what the browser code sends', () => {
    expect(isVoiceWav(wav(16_000))).toBe(true);
    expect(isVoiceWav(wav(16_000, (b) => b.writeUInt32LE(44_100, 24)))).toBe(false);
    expect(isVoiceWav(wav(16_000, (b) => b.writeUInt16LE(2, 22)))).toBe(false);
    expect(isVoiceWav(wav(16_000, (b) => b.write('OggS', 0)))).toBe(false);
  });

  it('refuses one too short to hold a word, too long, or missing', () => {
    expect(isVoiceWav(wav(100))).toBe(false);
    expect(isVoiceWav(wav(VOICE_MAX_BYTES / 2))).toBe(false);
    expect(isVoiceWav({})).toBe(false);
    expect(isVoiceWav(undefined)).toBe(false);
  });
});
