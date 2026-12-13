import { describe, expect, it } from 'vitest';
import { parseIntent, reserve } from './policy';

describe('private gallery search', () => {
  it('accepts only a single bounded purpose before waking the container', () => {
    expect(parseIntent({ query: '  café after dark  ' })).toEqual({
      query: 'café after dark',
    });
    expect(parseIntent({ warm: true })).toEqual({ warm: true });
    for (const value of [
      null,
      [],
      {},
      { query: 0 },
      { query: ' ' },
      { query: '\ud800' },
      { query: 'a'.repeat(161) },
      { warm: false },
      { warm: true, query: 'a' },
    ]) {
      expect(parseIntent(value)).toBeUndefined();
    }
  });

  it('reserves at most twenty cold minutes even when the object restarts', () => {
    let budget;
    for (let i = 0; i < 20; i++) {
      budget = reserve(i * 120_000, structuredClone(budget));
      expect(budget?.spent).toBe((i + 1) * 60_000);
    }
    expect(reserve(20 * 120_000, budget)).toBeUndefined();
    expect(reserve(86_400_000, budget)?.spent).toBe(60_000);
  });

  it('charges only the extension on bursts and rejects continuous traffic', () => {
    const first = reserve(0);
    expect(reserve(20_000, first)).toBe(first);
    expect(reserve(31_000, first)?.spent).toBe(91_000);
    let budget = first;
    for (let t = 0; t < 1_200_000; t += 1000) {
      const next = reserve(t, budget);
      if (!next) break;
      budget = next;
    }
    expect(budget!.spent).toBeLessThanOrEqual(1_200_000);
    expect(reserve(1_200_000, budget)).toBeUndefined();
  });
});
