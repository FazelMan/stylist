import { z } from 'zod';
import { toAsciiDigits } from './common';

/** Messenger channel types (Prisma enum `Messenger`). */
export const MESSENGER_TYPES = [
  'WHATSAPP',
  'TELEGRAM',
  'BALE',
  'EITAA',
  'RUBIKA',
  'PHONE',
  'INSTAGRAM',
] as const;
export const messengerTypeSchema = z.enum(MESSENGER_TYPES);
export type MessengerType = z.infer<typeof messengerTypeSchema>;

/** Host names whose profile link may be pasted instead of a bare id (docs phase-1 M1.2, T3). */
const LINK_HOSTS: Record<Exclude<MessengerType, 'PHONE'>, readonly string[]> = {
  WHATSAPP: ['wa.me', 'api.whatsapp.com'],
  TELEGRAM: ['t.me', 'telegram.me'],
  BALE: ['ble.ir'],
  EITAA: ['eitaa.com'],
  RUBIKA: ['rubika.ir'],
  INSTAGRAM: ['instagram.com'],
};

/** Decision Q54: id formats per messenger. */
const ID_PATTERN: Record<'TELEGRAM' | 'BALE' | 'EITAA' | 'RUBIKA' | 'INSTAGRAM', RegExp> = {
  TELEGRAM: /^[A-Za-z][A-Za-z0-9_]{4,31}$/,
  BALE: /^[A-Za-z][A-Za-z0-9_]{2,31}$/,
  EITAA: /^[A-Za-z][A-Za-z0-9_]{2,31}$/,
  RUBIKA: /^[A-Za-z][A-Za-z0-9_]{2,31}$/,
  INSTAGRAM: /^(?!\.)(?!.*\.\.)(?!.*\.$)[A-Za-z0-9._]{1,30}$/,
};

/**
 * If `input` is a link to one of `hosts`, returns its first path segment; if it is a link to any
 * other host, returns null; otherwise returns `input` unchanged.
 */
function stripLink(input: string, hosts: readonly string[]): string | null {
  const looksLikeLink = /^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\//i.test(input);
  if (!looksLikeLink) return input;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (!hosts.includes(host)) return null;
  return decodeURIComponent(url.pathname.split('/').find((p) => p.length > 0) ?? '');
}

/** Iranian mobile (09…) or landline (0XX…) → international digits without "+", e.g. 989121234567. */
function iranNumber(digits: string, allowLandline: boolean): string | null {
  const local = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(digits);
  if (local?.[1]) return `98${local[1]}`;
  if (allowLandline) {
    const land = /^(?:\+98|0098|98|0)([1-8]\d{9})$/.exec(digits);
    if (land?.[1]) return `98${land[1]}`;
  }
  return null;
}

/**
 * Normalizes what a seller typed for a channel to the stored value, or null when it is not valid.
 * Phone-based channels store international digits; the others store the bare id or username.
 * Accepts Persian/Arabic digits, spaces, dashes, a leading 0, +98 or 0098, a leading "@" and a
 * pasted profile link of the same messenger.
 */
export function normalizeChannelValue(type: MessengerType, input: string): string | null {
  const raw = toAsciiDigits(input).trim();
  if (!raw) return null;

  if (type === 'WHATSAPP' || type === 'PHONE') {
    let value = raw.replace(/^tel:/i, '');
    if (type === 'WHATSAPP') {
      const stripped = stripLink(value, LINK_HOSTS.WHATSAPP);
      if (stripped === null) return null;
      value = stripped;
    }
    const digits = value.replace(/[\s\-().]/g, '');
    if (!/^\+?\d+$/.test(digits)) return null;
    const iran = iranNumber(digits, type === 'PHONE');
    if (iran) return iran;
    // A foreign number only with an explicit country code (+ or 00), E.164 length.
    const foreign = /^(?:\+|00)([1-9]\d{7,14})$/.exec(digits);
    if (foreign?.[1] && !foreign[1].startsWith('98')) return foreign[1];
    return null;
  }

  const stripped = stripLink(raw, LINK_HOSTS[type]);
  if (stripped === null) return null;
  const id = stripped.replace(/^@/, '');
  return ID_PATTERN[type].test(id) ? id : null;
}

/** Only WhatsApp links can carry the order text; other channels get a copy-text button (T3). */
export function supportsPrefilledText(type: MessengerType): boolean {
  return type === 'WHATSAPP';
}

/** Chat link for a stored (normalized) channel value. `orderText` is used only by WhatsApp. */
export function channelLink(type: MessengerType, value: string, orderText?: string): string {
  switch (type) {
    case 'WHATSAPP':
      return orderText
        ? `https://wa.me/${value}?text=${encodeURIComponent(orderText)}`
        : `https://wa.me/${value}`;
    case 'TELEGRAM':
      return `https://t.me/${value}`;
    case 'BALE':
      return `https://ble.ir/${value}`;
    case 'EITAA':
      return `https://eitaa.com/${value}`;
    case 'RUBIKA':
      return `https://rubika.ir/${value}`;
    case 'PHONE':
      // Decision Q59: with the country code (RFC 3966).
      return `tel:+${value}`;
    case 'INSTAGRAM':
      return `https://instagram.com/${value}`;
  }
}

export interface OrderTextInput {
  /** M3.7: the words of the storefront's language (default: Persian). */
  labels?: { greeting: string; color: string; size: string };
  title: string;
  color?: string | null;
  size?: string | null;
  productUrl: string;
  /** M1.9: «سایز مناسب بود؟» page of this order. */
  fitUrl?: string | null;
}

/** Standard order text (phase-1 M1.2); color and size are left out when not chosen. */
export function buildOrderText({
  title,
  color,
  size,
  productUrl,
  fitUrl,
  labels = { greeting: 'سلام، این محصول را می‌خواهم:', color: 'رنگ', size: 'سایز' },
}: OrderTextInput): string {
  const parts = [`${labels.greeting} ${title}`];
  if (color) parts.push(`${labels.color} ${color}`);
  if (size) parts.push(`${labels.size} ${size}`);
  parts.push(productUrl);
  const text = parts.join(' — ');
  // M1.9 task 8: the seller can forward this link after delivery («سایز مناسب بود؟»).
  return fitUrl ? `${text}\nبعد از تحویل: سایز مناسب بود؟ ${fitUrl}` : text;
}
