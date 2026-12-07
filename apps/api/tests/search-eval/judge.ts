// Graded relevance (0–3) and nDCG@k for the M2.1 search quality gate.
import type { Fit, Gender, Truth } from './corpus';

/**
 * What the shopper means by a query, written down by a human judge. Hard constraints (category,
 * gender, price, size) make a product irrelevant when broken; soft ones (color, fit, material,
 * pattern, occasion) lower the grade.
 */
export interface Want {
  /** Category ids; a parent id (`outer`) accepts its children. */
  category?: string[];
  gender?: Gender;
  size?: string;
  minRial?: number;
  maxRial?: number;
  color?: string;
  fit?: Fit;
  material?: string;
  pattern?: string;
  occasion?: string;
}

export interface EvalQuery {
  q: string;
  want: Want;
}

function categoryOk(truth: Truth, ids: string[]): boolean {
  return ids.some((id) => truth.category === id || truth.category.startsWith(`${id}.`));
}

export function grade(truth: Truth, want: Want): 0 | 1 | 2 | 3 {
  if (want.category && !categoryOk(truth, want.category)) return 0;
  if (want.gender && truth.gender !== want.gender && truth.gender !== 'UNISEX') return 0;
  if (want.size && !truth.sizes.includes(want.size)) return 0;
  if (want.maxRial !== undefined && truth.priceRial > want.maxRial) return 0;
  if (want.minRial !== undefined && truth.priceRial < want.minRial) return 0;
  const soft: boolean[] = [];
  if (want.color) soft.push(truth.color === want.color);
  if (want.fit) soft.push(truth.fit === want.fit);
  if (want.material) soft.push(truth.material === want.material);
  if (want.pattern) soft.push(truth.pattern === want.pattern);
  if (want.occasion) soft.push(truth.occasion === want.occasion);
  const missing = soft.filter((ok) => !ok).length;
  if (missing === 0) return 3;
  if (!want.category && missing === soft.length) return 0;
  if (missing === 1 && soft.length >= 2) return 2;
  return 1;
}

const gain = (g: number) => 2 ** g - 1;

function dcg(grades: readonly number[], k: number): number {
  let sum = 0;
  for (let i = 0; i < Math.min(k, grades.length); i++) {
    sum += gain(grades[i] ?? 0) / Math.log2(i + 2);
  }
  return sum;
}

/** nDCG@k of the returned grades against the best possible order of every grade in the corpus. */
export function ndcgAt(returned: readonly number[], all: readonly number[], k = 10): number {
  const ideal = dcg(
    [...all].sort((a, b) => b - a),
    k,
  );
  return ideal === 0 ? 1 : dcg(returned, k) / ideal;
}
