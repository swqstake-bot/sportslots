import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type AutoBetSettings } from '../store/autoBetStore';
import { buildSettingsUpdate, checkChanges, settingsCatalog, settingsForAi } from './aiSettingsPatch';

const base: AutoBetSettings = {
  ...DEFAULT_SETTINGS,
  stopLossUsd: 20,
  dailyStakeLimitUsd: 50,
  dryRun: true,
  stakeShield: { ...DEFAULT_SETTINGS.stakeShield },
};

describe('checkChanges', () => {
  it('parses numbers, booleans, enums and dates', () => {
    const out = checkChanges(
      [
        { field: 'minOdds', value: '1,4', reason: 'r' },
        { field: 'onlyToday', value: 'true', reason: 'r' },
        { field: 'gameType', value: 'Live', reason: 'r' },
        { field: 'maxKickoffDate', value: '2026-12-24', reason: 'r' },
        { field: 'minLegs', value: '2.6', reason: 'r' },
      ],
      base
    );
    expect(out.map((c) => [c.field, c.after, c.valid])).toEqual([
      ['minOdds', 1.4, true],
      ['onlyToday', true, true],
      ['gameType', 'live', true],
      ['maxKickoffDate', '2026-12-24', true],
      ['minLegs', 3, true],
    ]);
  });

  it('rejects unknown fields, out-of-range values and unknown sports', () => {
    const out = checkChanges(
      [
        { field: 'currency', value: 'btc', reason: '' },
        { field: 'maxLegs', value: '40', reason: '' },
        { field: 'strategy', value: 'AllIn', reason: '' },
        { field: 'sportSlug', value: 'curling', reason: '' },
      ],
      base,
      { sportSlugs: ['soccer', 'tennis'] }
    );
    expect(out.every((c) => !c.valid)).toBe(true);
    expect(out[0].problem).toMatch(/not a setting/);
    expect(out[1].problem).toMatch(/maximum/);
  });

  it('accepts listed sports and the special slugs', () => {
    const out = checkChanges([{ field: 'sportSlug', value: 'tennis', reason: '' }], base, { sportSlugs: ['soccer', 'tennis'] });
    expect(out[0].valid).toBe(true);
    expect(checkChanges([{ field: 'sportSlug', value: 'all', reason: '' }], base, { sportSlugs: ['soccer'] })[0].valid).toBe(true);
  });

  it('marks loosened limits, higher stakes and dry run off as risky', () => {
    const out = checkChanges(
      [
        { field: 'stopLossUsd', value: '0', reason: '' },
        { field: 'dailyStakeLimitUsd', value: '100', reason: '' },
        { field: 'amount', value: '5', reason: '' },
        { field: 'dryRun', value: 'false', reason: '' },
        { field: 'takeProfitUsd', value: '0', reason: '' },
        { field: 'stopLossUsd', value: '10', reason: '' },
      ],
      base
    );
    const byField = Object.fromEntries(out.map((c) => [c.field, c]));
    // later duplicate wins: stop-loss tightened from 20 to 10 is fine
    expect(byField.stopLossUsd.risky).toBe(false);
    expect(byField.dailyStakeLimitUsd.risky).toBe(true);
    expect(byField.amount.risky).toBe(true);
    expect(byField.dryRun.riskNote).toMatch(/real bets/i);
    expect(byField.takeProfitUsd.risky).toBe(false);
  });

  it('flags values equal to the current one as unchanged', () => {
    const out = checkChanges([{ field: 'minOdds', value: String(base.minOdds), reason: '' }], base);
    expect(out[0].unchanged).toBe(true);
  });
});

describe('buildSettingsUpdate', () => {
  it('builds nested shield updates and keeps min ≤ max', () => {
    const checked = checkChanges(
      [
        { field: 'stakeShield.enabled', value: 'true', reason: '' },
        { field: 'minOdds', value: '6', reason: '' },
        { field: 'minLegs', value: '8', reason: '' },
        { field: 'maxKickoffDate', value: '2026-12-31', reason: '' },
        { field: 'currency', value: 'btc', reason: '' },
      ],
      { ...base, onlyToday: true }
    );
    const update = buildSettingsUpdate(checked, { ...base, onlyToday: true });
    expect(update.stakeShield).toEqual({ ...base.stakeShield, enabled: true });
    expect(update.minOdds).toBe(base.maxOdds);
    expect(update.maxOdds).toBe(6);
    expect(update.minLegs).toBe(base.maxLegs);
    expect(update.maxLegs).toBe(8);
    expect(update.onlyToday).toBe(false);
    expect('currency' in update).toBe(false);
  });

  it('skips unchanged and invalid entries', () => {
    const checked = checkChanges([{ field: 'minOdds', value: String(base.minOdds), reason: '' }, { field: 'maxLegs', value: 'x', reason: '' }], base);
    expect(buildSettingsUpdate(checked, base)).toEqual({});
  });
});

describe('catalog', () => {
  it('lists every field with a type and exposes only whitelisted settings', () => {
    const catalog = settingsCatalog();
    expect(catalog.length).toBeGreaterThan(20);
    expect(catalog.every((f) => typeof f.key === 'string' && typeof f.type === 'string')).toBe(true);
    const visible = settingsForAi(base);
    expect('currency' in visible).toBe(false);
    expect(visible['stakeShield.enabled']).toBe(false);
  });
});
