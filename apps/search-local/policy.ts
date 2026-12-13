export type Budget = { day: number; spent: number; until: number };

export function reserve(now: number, previous?: Budget): Budget | undefined {
  const day = Math.floor(now / 86_400_000);
  const budget = previous?.day === day ? previous : { day, spent: 0, until: 0 };
  if (budget.until >= now + 30_000) return budget;
  const until = now + 60_000;
  const spent = budget.spent + until - Math.max(now, budget.until);
  if (spent > 20 * 60_000)
    return budget.until > now + 5_000 ? budget : undefined;
  return { day, spent, until };
}

export function parseIntent(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1)
    return;
  if ('warm' in value && value.warm === true) return { warm: true } as const;
  if ('query' in value && typeof value.query === 'string') {
    const query = value.query.trim();
    if (query && value.query.length <= 160 && !/[\uD800-\uDFFF]/u.test(query))
      return { query };
  }
}
