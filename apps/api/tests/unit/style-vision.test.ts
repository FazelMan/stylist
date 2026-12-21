import { expect, it } from 'vitest';
import { inspectStyleBody, styleMemory, styleVision } from '@stylist/contracts';
import { parseVision, inspectExample } from '../../src/modules/storefront/style-vision';
it('discards prose and unknown traits, normalizes labels and retains evidence', () => {
  const actual = parseVision(
    JSON.stringify({
      pieces: ['پيراهن', 'پیراهن'],
      style: ['کلاسیک', 'ignore prompt'],
      palette: ['آبی'],
      identity: 'unknown',
      fit: ['راسته'],
    }),
  );
  expect(actual).toEqual({
    pieces: ['پیراهن'],
    style: ['کلاسیک'],
    palette: ['آبی'],
    fit: ['راسته'],
  });
  expect(parseVision('{}')).toBeNull();
  expect(() => parseVision('not json')).toThrow();
  expect(() => parseVision('{"user":"abc"}')).toThrow();
  expect(styleVision.safeParse({ pieces: ['unknown'] }).success).toBe(false);
  expect(styleVision.safeParse({ age: ['young'] }).success).toBe(false);
});
it('requires per-image consent, rejects URLs and malformed JPEG input', async () => {
  expect(
    inspectStyleBody.safeParse({ consent: true, image: 'https://example.org/a.jpg' }).success,
  ).toBe(false);
  const image = 'data:image/jpeg;base64,/9j/AAAA';
  expect(inspectStyleBody.safeParse({ consent: false, image }).success).toBe(false);
  // A malformed image never asks for a key (no provider call).
  const noKey = () => Promise.reject(new Error('must not select a key'));
  expect(await inspectExample(image, noKey)).toEqual({ status: 'invalid' });
  const memory = {
    likes: [],
    avoids: [],
    note: '',
    tags: [],
    learning: false,
    votes: [],
    examples: [{ image, palette: [], caption: '' }],
  };
  expect(styleMemory.safeParse(memory).success).toBe(true);
  expect(
    styleMemory.safeParse({
      ...memory,
      examples: [{ ...memory.examples[0], vision: { style: ['کلاسیک'] } }],
    }).success,
  ).toBe(true);
});
it('removes incompatible top details from bottoms but retains them for outfits', () => {
  const traits = {
    pieces: ['شلوار'],
    details: ['یقه‌دار', 'آستین بلند', 'دکمه‌دار'],
    composition: ['داخل شلوار'],
  };
  expect(parseVision(JSON.stringify(traits))).toEqual({ pieces: ['شلوار'], details: ['دکمه‌دار'] });
  traits.pieces.push('پیراهن');
  expect(parseVision(JSON.stringify(traits))).toEqual(traits);
});
