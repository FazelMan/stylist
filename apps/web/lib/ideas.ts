'use client';
import { fa } from '@stylist/i18n';
import { useEffect, useState } from 'react';

/** Idea texts of fa.json (numbered keys), in their file order. */
export const SEARCH_IDEAS: readonly string[] = Object.values(fa.discovery.ideas);
export const STYLIST_IDEAS: readonly string[] = Object.values(fa.stylist.ideas);
export const STYLIST_SAMPLES: readonly string[] = Object.values(fa.stylist.samples);

/** How long one idea stays in an empty field before the next one. */
const ROTATE_MS = 6_000;

/** A random index other than `current` (when there is another one). */
export function nextIdea(
  length: number,
  current: number,
  random: () => number = Math.random,
): number {
  if (length < 2) return 0;
  const step = 1 + Math.floor(random() * (length - 1));
  return (current + step) % length;
}

/**
 * Placeholder that gives the shopper an idea (owner, 1405/09/23: «هربار یه متن رندم … حتی متن‌های
 * خیلی عجیب»): the first idea on the server render (no hydration mismatch), a random one once the
 * page runs, then another every few seconds while `active` (the field is empty).
 */
export function useIdea(ideas: readonly string[], active = true): string {
  const [index, setIndex] = useState(0);
  const [shuffled, setShuffled] = useState(false);
  useEffect(() => {
    const pick = () => {
      setIndex((i) => nextIdea(ideas.length, i));
    };
    // A random idea right after the first render, then a new one every few seconds.
    const first = shuffled
      ? null
      : setTimeout(() => {
          pick();
          setShuffled(true);
        }, 0);
    const timer = active ? setInterval(pick, ROTATE_MS) : null;
    return () => {
      if (first) clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [ideas, active, shuffled]);
  return ideas[index] ?? '';
}
