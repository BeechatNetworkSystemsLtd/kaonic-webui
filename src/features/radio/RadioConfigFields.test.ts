import { describe, expect, it } from 'vitest';
import { createMockApi, memoryStore } from '../../api/mock/mockApi';
import { ADAPTATION_DEFAULT, draftProblems } from './RadioConfigFields';

const band = async () => {
  const api = createMockApi({ latencyMs: 0, storage: memoryStore() });
  await api.auth.setup({ mode: 'member', password: 'correct-horse', codename: 'kaon7qjt' });
  return (await api.radio.bands()).find((one) => one.id === 'a_24')!;
};
const limits = { minHz: 2_400_000_000, maxHz: 2_483_500_000 };

describe('draftProblems', () => {
  it('never ties the TX power to the adaptation settings', async () => {
    const { config } = await band();
    const low = { ...config, txPower: 2 };
    expect(draftProblems({ ...low, adaptation: { ...ADAPTATION_DEFAULT, enabled: false } }, limits)['adaptation.power.min']).toBeUndefined();
    const powerOff = { ...ADAPTATION_DEFAULT, enabled: true, power: { ...ADAPTATION_DEFAULT.power, enabled: false } };
    expect(draftProblems({ ...low, adaptation: powerOff }, limits)['adaptation.power.min']).toBeUndefined();
    expect(draftProblems({ ...low, adaptation: { ...ADAPTATION_DEFAULT, enabled: true } }, limits)).toEqual({});
  });
});
