import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankMemory, recordVote, signals } from './style-memory.ts';

/** @param {string} id */
const look = (id) => ({ items: [{ variantId: id, title: 'شلوار جین راسته', color: 'مشکی' }] });
await test('repeat toggles a vote and reversing it does not duplicate it', () => {
  const first = recordVote({ ...blankMemory, learning: true }, look('a'), true);
  assert.deepEqual(signals(first).positive, ['مشکی', 'راسته', 'جین']);
  assert.equal(recordVote(first, look('a'), true).votes.length, 0);
  const reversed = recordVote(first, look('a'), false);
  assert.equal(reversed.votes.length, 1);
  assert.deepEqual(signals(reversed).negative, []);
  const second = recordVote(reversed, look('b'), false);
  assert.ok(signals(second).avoid.includes('مشکی'));
  assert.ok(!signals({ ...second, likes: ['مشکی'] }).avoid.includes('مشکی'));
  assert.deepEqual(signals({ ...second, learning: false }).avoid, []);
});
await test('uses visual palette and preferences without sending an image in ranking signals', () => {
  const s = signals({
    ...blankMemory,
    note: 'جین دوست ندارم',
    examples: [{ palette: ['آبی'], caption: 'کتان', image: 'private' }],
  });
  assert.ok(s.prefer.includes('آبی') && s.prefer.includes('کتان') && !s.prefer.includes('جین'));
  assert.ok(s.avoid.includes('جین'));
  assert.ok(!JSON.stringify(s).includes('private'));
});
await test('retains the last 16 outfits only', () => {
  let profile = blankMemory;
  for (let i = 0; i < 30; i++) profile = recordVote(profile, look(String(i)), true);
  assert.equal(profile.votes.length, 16);
  assert.equal(profile.votes[15].id, '14');
});
await test('uses approved semantic cues across examples, but explicit exclusions win', () => {
  const s = signals({
    ...blankMemory,
    avoids: ['جین'],
    examples: [
      {
        image: 'private',
        palette: ['آبی'],
        caption: '',
        vision: { texture: ['جین'], fit: ['آزاد'], style: ['کژوال'] },
      },
      {
        image: 'private',
        caption: '',
        palette: [],
        vision: { texture: ['کتان'], style: ['مینیمال'] },
      },
    ],
  });
  assert.ok(s.prefer.includes('آزاد') && s.prefer.includes('مینیمال') && s.prefer.includes('کتان'));
  assert.ok(!s.prefer.includes('جین'));
});
await test('a negative Persian clause never becomes a preference', () => {
  for (const [note, word] of [
    ['صورتی اصلاً نه', 'صورتی'],
    ['از رنگ قرمز متنفرم', 'قرمز'],
    ['قرمز هرگز', 'قرمز'],
    ['هیچ‌وقت راه‌راه نمی‌پوشم', 'راه‌راه'],
  ]) {
    const s = signals({ ...blankMemory, note });
    assert.ok(!s.prefer.includes(word) && s.avoid.includes(word), note);
  }
  const mixed = signals({ ...blankMemory, note: 'آبی دوست دارم، ولی سبز نه' });
  assert.deepEqual([mixed.prefer, mixed.avoid], [['آبی'], ['سبز']]);
  // An explicit like is the user's direct choice and outranks a negation in free text.
  assert.ok(signals({ ...blankMemory, likes: ['سبز'], note: 'سبز نه' }).prefer.includes('سبز'));
});
