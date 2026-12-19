export function nextRandom(state: { rngState: number }): number {
  let t = (state.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(state: { rngState: number }, min: number, max: number): number {
  return min + nextRandom(state) * (max - min);
}

export function randInt(state: { rngState: number }, min: number, max: number): number {
  return Math.floor(randRange(state, min, max + 1));
}
