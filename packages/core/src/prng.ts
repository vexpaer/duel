/**
 * Deterministic Xoshiro128** PRNG for simulation, weapon spread, recoil sway, and replay parity.
 * Never use Math.random() inside deterministic simulation code.
 */
function splitmix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

export function hashParts(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    const v = (parts[i] | 0) >>> 0;
    h ^= v;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export class Xoshiro128 {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: number) {
    const gen = splitmix32(seed >>> 0);
    this.s0 = gen() || 1;
    this.s1 = gen() || 2;
    this.s2 = gen() || 3;
    this.s3 = gen() || 4;
  }

  static fromParts(...parts: number[]): Xoshiro128 {
    return new Xoshiro128(hashParts(...parts));
  }

  nextUint32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = rotl(this.s3, 11);
    return result >>> 0;
  }

  /** Returns [0, 1) */
  nextFloat(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Returns [min, max) */
  nextRange(min: number, max: number): number {
    return min + (max - min) * this.nextFloat();
  }

  /** Returns integer in [min, max] inclusive */
  nextInt(min: number, max: number): number {
    const span = max - min + 1;
    if (span <= 1) return min;
    return min + Math.floor(this.nextFloat() * span);
  }
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}
