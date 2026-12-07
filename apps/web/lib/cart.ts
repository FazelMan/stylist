'use client';
import {
  CART_MAX_LINES,
  CART_MAX_QUANTITY,
  type LocalCartLine,
  cartStorageKey,
  localCartSchema,
} from '@stylist/contracts';
import { useCallback, useEffect, useState } from 'react';

export type { LocalCartLine };

/**
 * The storefront cart (M2.6, ADR 0025): one per shop, in this browser only. The display fields
 * are a snapshot for the cart page; the server reads price and stock again when the order is
 * placed and never trusts these numbers.
 */
const EVENT = 'stylist-cart';

export function readCart(slug: string): LocalCartLine[] {
  try {
    const raw = window.localStorage.getItem(cartStorageKey(slug));
    const parsed = localCartSchema.safeParse(raw ? JSON.parse(raw) : []);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function writeCart(slug: string, lines: LocalCartLine[]): void {
  try {
    if (lines.length === 0) window.localStorage.removeItem(cartStorageKey(slug));
    else window.localStorage.setItem(cartStorageKey(slug), JSON.stringify(lines));
  } catch {
    // private mode: the cart lives only on this page
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: slug }));
}

/** Adds a line (the same variant adds up, capped); returns false when the cart is full. */
export function addToCart(slug: string, line: LocalCartLine): boolean {
  const lines = readCart(slug);
  const same = lines.find((l) => l.variantId === line.variantId);
  if (same) {
    same.quantity = Math.min(CART_MAX_QUANTITY, same.quantity + line.quantity);
  } else {
    if (lines.length >= CART_MAX_LINES) return false;
    lines.push(line);
  }
  writeCart(slug, lines);
  return true;
}

/** The cart of one shop, kept in step across tabs and components. */
export function useCart(slug: string): {
  lines: LocalCartLine[];
  ready: boolean;
  set: (lines: LocalCartLine[]) => void;
} {
  const [lines, setLines] = useState<LocalCartLine[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const load = () => {
      setLines(readCart(slug));
      setReady(true);
    };
    load();
    window.addEventListener(EVENT, load);
    window.addEventListener('storage', load);
    return () => {
      window.removeEventListener(EVENT, load);
      window.removeEventListener('storage', load);
    };
  }, [slug]);
  const set = useCallback(
    (next: LocalCartLine[]) => {
      writeCart(slug, next);
    },
    [slug],
  );
  return { lines, ready, set };
}
