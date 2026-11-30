/** Letters in pairs, starting E/T, I/A, N/M, then the three controls you need first (Req 7.1). */
export const LESSONS: readonly (readonly string[])[] = [
  ['E', 'T'],
  ['I', 'A'],
  ['N', 'M'],
  ['SPACE', 'ERASE', 'SPEAK'],
  ['S', 'O'],
  ['R', 'H'],
  ['D', 'L'],
  ['U', 'C'],
  ['W', 'F'],
  ['G', 'Y'],
  ['P', 'B'],
  ['V', 'K'],
  ['J', 'X'],
  ['Q', 'Z'],
];

/** Accuracy is judged over this many recent tries. */
export const WINDOW = 20;
/** Accuracy needed to unlock the next lesson. */
export const PASS = 0.9;

export function pickTarget(items: readonly string[], avoid?: string): string {
  const pool = items.length > 1 ? items.filter((i) => i !== avoid) : items;
  return pool[Math.floor(Math.random() * pool.length)] ?? items[0] ?? 'E';
}
