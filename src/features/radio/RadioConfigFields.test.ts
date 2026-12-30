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

  it('names what 4-FSK and the fastest QPSK mode need', async () => {
    const { config } = await band();
    const fsk = { kind: 'fsk' as const, symbolRateKhz: 200, modulationIndex: 1, order: 4 as const, fec: false, whitening: true, preamble: 8 };
    expect(draftProblems({ ...config, modulation: { ...fsk, bt: 0.5 } }, limits)['modulation.bt']).toBeDefined();
    expect(draftProblems({ ...config, modulation: { ...fsk, bt: 2 } }, limits)['modulation.bt']).toBeUndefined();
    const qpsk = { kind: 'qpsk' as const, rateMode: 4 };
    expect(draftProblems({ ...config, modulation: { ...qpsk, chipRateKhz: 1000 } }, limits)['modulation.rate_mode']).toBeDefined();
    expect(draftProblems({ ...config, modulation: { ...qpsk, chipRateKhz: 2000 } }, limits)['modulation.rate_mode']).toBeUndefined();
  });
});
