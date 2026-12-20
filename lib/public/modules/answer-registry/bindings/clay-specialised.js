export function bind(spec, api) {
  if (spec.kind !== 'candles' || spec.period === undefined) return spec;
  return { ...spec, period: api.resolve(spec.period, 1, spec.rows.length, true) };
}

export function choices(spec) { return spec.kind === 'candles' && spec.rows; }
