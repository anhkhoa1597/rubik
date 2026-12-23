/**
 * Fixed default deterministic seed for Playground's primary session scramble stream.
 * Guarantees reloads preserve the exact same scramble sequence.
 */
export const DEFAULT_PLAYGROUND_SCRAMBLE_SEED = 0x52_55_42_49; // "RUBI" = 1381319241

/**
 * 32-bit FNV-1a string hash returning an unsigned 32-bit integer.
 */
export function hashSeedString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Derives a fixed deterministic seed for a session ID.
 * Default session uses `DEFAULT_PLAYGROUND_SCRAMBLE_SEED`; other sessions get
 * distinct deterministic seeds derived from their ID.
 */
export function deriveSessionScrambleSeed(sessionId?: string | null): number {
  if (!sessionId || sessionId === 'default-session') {
    return DEFAULT_PLAYGROUND_SCRAMBLE_SEED;
  }
  return (DEFAULT_PLAYGROUND_SCRAMBLE_SEED ^ hashSeedString(sessionId)) >>> 0;
}

/**
 * Fast, uniform, 100% deterministic Mulberry32 PRNG yielding numbers in `[0, 1)`.
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates a deterministic RNG strictly scoped to `(baseSeed, scopeKey, index)`.
 * Because every index mixes its own independent avalanche seed, jumping forward,
 * stepping backward (`<`), or reloading always reproduces the exact same scramble
 * at index `k`.
 */
export function createScrambleRng(
  baseSeed: number,
  scopeKey: string,
  index: number,
): () => number {
  const safeIndex = Math.max(0, Math.floor(index));
  const mixed =
    (hashSeedString(`${baseSeed >>> 0}:${scopeKey}:${safeIndex}`) ^
      Math.imul((safeIndex + 1) >>> 0, 0x9e3779b1)) >>>
    0;
  return createMulberry32(mixed);
}
