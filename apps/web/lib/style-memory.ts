import type { StyleMemory, StylistOutfit } from '@stylist/contracts';

export const blankMemory: StyleMemory = {
  note: '',
  tags: [],
  likes: [],
  avoids: [],
  examples: [],
  learning: false,
  votes: [],
};
export const styleTags = [
  'مینیمال',
  'کلاسیک',
  'رسمی',
  'اسپرت',
  'کژوال',
  'خیابانی',
  'اورسایز',
  'آزاد',
  'راسته',
  'جذب',
  'ساده',
  'طرح‌دار',
  'لینن',
  'کتان',
  'جین',
  'چرم',
  'بافت',
  'راه‌راه',
  'چهارخانه',
  'مات',
  'روشن',
  'تیره',
];
export const hues = [
  'مشکی',
  'سفید',
  'خاکستری',
  'کرم',
  'قهوه‌ای',
  'سرمه‌ای',
  'آبی',
  'سبز',
  'قرمز',
  'صورتی',
  'بنفش',
  'زرد',
  'نارنجی',
  'طوسی',
  'بژ',
  'زیتونی',
  'زرشکی',
];
const unique = (words: string[], n = 8) =>
  [...new Set(words.map((w) => w.trim()).filter((w) => w.length >= 2 && w.length <= 30))].slice(
    0,
    n,
  );
const terms = (s: string) => styleTags.filter((tag) => s.includes(tag));
const negation =
  /نمی|ندارم|نپوش|بدم می|نپسند|دوست ندار|متنفر|بیزار|هرگز|هیچ[‌ ]?وقت|ممنوع|(?:^|\s)نه(?:\s|$)/;
export function outfitId(outfit: StylistOutfit) {
  return outfit.items
    .map((i) => i.variantId)
    .sort()
    .join('|')
    .slice(0, 240);
}
export function recordVote(profile: StyleMemory, outfit: StylistOutfit, positive: boolean) {
  const id = outfitId(outfit);
  const colors = unique(outfit.items.map((i) => i.color));
  const vote = {
    id,
    positive,
    colors,
    terms: unique(terms(outfit.items.map((i) => i.title).join(' '))),
  };
  const rest = profile.votes.filter((v) => v.id !== id);
  const repeated = profile.votes.some((v) => v.id === id && v.positive === positive);
  return { ...profile, votes: repeated ? rest : [vote, ...rest].slice(0, 16) };
}
export function semanticTraits(profile: StyleMemory) {
  // Interleave photos so a single detailed reference cannot consume the entire ranking budget.
  const groups = [
    'style',
    'fit',
    'pieces',
    'pattern',
    'texture',
    'details',
    'palette',
    'composition',
    'season',
    'occasion',
  ] as const;
  return [
    ...new Set(
      [0, 1, 2, 3, 4, 5, 6, 7].flatMap((index) =>
        groups.flatMap((k) => profile.examples.flatMap((e) => e.vision?.[k]?.[index] ?? [])),
      ),
    ),
  ];
}
export function signals(profile: StyleMemory) {
  const scores = new Map<string, number>();
  if (profile.learning)
    for (const v of profile.votes)
      for (const w of new Set([...v.colors, ...v.terms]))
        scores.set(w, (scores.get(w) ?? 0) + (v.positive ? 1 : -1));
  const learned = [...scores].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const positive = learned.filter(([, score]) => score > 0).map(([w]) => w);
  const negative = learned.filter(([, score]) => score <= -2).map(([w]) => w);
  const note = [profile.note, ...profile.examples.map((e) => e.caption)].join('\n');
  const explicit = unique([...profile.likes, ...profile.tags], 12);
  // A clause is negative as a whole: «سبز نه», «از قرمز متنفرم» must never become a preference.
  const clauses = note.split(/[،؛.\n!؟?]|\s+(?:ولی|اما|در عوض)\s+/);
  const negated = clauses.filter((t) => negation.test(t));
  const affirmed = clauses.filter((t) => !negation.test(t)).join('\n');
  const rejected = [...hues, ...styleTags].filter((t) => negated.some((s) => s.includes(t)));
  const avoid = unique(
    [...profile.avoids, ...[...negative, ...rejected].filter((w) => !explicit.includes(w))],
    12,
  );
  const prefer = unique(
    [
      ...explicit,
      ...semanticTraits(profile).slice(0, 6),
      ...profile.examples.flatMap((e) => e.vision?.palette ?? e.palette),
      ...positive,
      ...terms(affirmed),
      ...hues.filter((h) => affirmed.includes(h)),
    ].filter((w) => !avoid.includes(w)),
    12,
  );
  return { prefer, avoid, positive, negative };
}
