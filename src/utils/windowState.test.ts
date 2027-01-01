import { describe, expect, it } from 'vitest';
import { fitWindowState, MIN_HEIGHT, MIN_WIDTH } from '../../electron/windowState';

const main = { x: 0, y: 0, width: 1920, height: 1040 };
const second = { x: 1920, y: 0, width: 1280, height: 1000 };

describe('fitWindowState', () => {
  it('starts with a usable size when nothing is stored', () => {
    const state = fitWindowState(null, [main]);
    expect(state.x).toBeUndefined();
    expect(state.width).toBeGreaterThanOrEqual(MIN_WIDTH);
    expect(state.maximized).toBe(false);
  });
  it('comes back where it was, also on the second screen', () => {
    const stored = { x: 2000, y: 50, width: 1100, height: 700, maximized: true };
    expect(fitWindowState(stored, [main, second])).toEqual(stored);
  });
  it('drops the position when that screen is gone', () => {
    expect(fitWindowState({ x: 2000, y: 50, width: 1100, height: 700 }, [main])).toEqual({ width: 1100, height: 700, maximized: false });
  });
  it('repairs sizes that are broken or too large', () => {
    expect(fitWindowState({ width: 10, height: 'x' }, [main])).toMatchObject({ width: MIN_WIDTH });
    expect(fitWindowState({ width: 9000, height: 9000 }, [main])).toMatchObject({ width: 1920, height: 1040 });
    expect(fitWindowState({ width: 900, height: 1 }, [main]).height).toBe(MIN_HEIGHT);
  });
});
