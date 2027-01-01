import { expect, it } from 'vitest';
import { addToSeries, emptySeries } from './series';

it('stays bounded and always ends with the latest value', () => {
  let series = emptySeries();
  for (let i = 1; i <= 20_000; i += 1) {
    series = addToSeries(series, i);
    expect(series.values[series.values.length - 1]).toBe(i);
  }
  expect(series.values.length).toBeLessThanOrEqual(801);
  expect(series.values[0]).toBe(0);
});
