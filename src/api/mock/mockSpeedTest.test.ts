import { describe, expect, it } from 'vitest';
import { ApiError } from '../errors';
import type { Peer } from '../types';
import { capacityKbps, createMockSpeedTest, steadyKbps } from './mockSpeedTest';

const authed = <A extends unknown[], R>(handler: (...args: A) => R) => async (...args: A) => handler(...args);

function peer(overrides: Partial<Peer> = {}): Peer {
  return {
    id: 'ab'.repeat(16),
    codename: 'kaon6v72',
    tag: '',
    online: true,
    firstSeenTs: 0,
    lastSeenTs: 0,
    list: 'whitelist',
    version: '0.4.1',
    hops: 1,
    viaId: null,
    rssi: -70,
    rttMs: 400,
    tunnelIp: '10.20.31.7',
    trust: { network: 'ours', isAdmin: false, provisioning: null },
    link: { state: 'active', detail: null },
    ...overrides,
  } as Peer;
}

function bench(node: Peer = peer()) {
  let now = 1_000_000;
  const api = createMockSpeedTest(authed, () => node, () => now);
  return { api, advance: (ms: number) => void (now += ms) };
}

const reason = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof ApiError ? error.reason ?? error.code : String(error);
  }
  return 'resolved';
};

describe('mock speed tests', () => {
  it('a direct MCS6 link moves about 1.4 Mbit/s, less over more hops', () => {
    expect(capacityKbps('radio', 1)).toBe(1400);
    expect(capacityKbps('radio', 2)).toBe(700);
    expect(capacityKbps('tcp', 1)).toBeLessThan(capacityKbps('udp', 1));
  });

  it('the steady figure leaves out the climb', () => {
    expect(steadyKbps([])).toBeNull();
    expect(steadyKbps([200, 400, 800, 1200, 1300, 1350, 1300, 1350, 1300, 1350])).toBe(1325);
  });

  it('fills the result every second and finishes', async () => {
    const { api, advance } = bench();
    const job = await api.start(peer().id, { mode: 'udp', direction: 'both', durationS: 5 });
    expect(job.state).toBe('running');
    advance(3_000);
    const running = await api.job(job.id);
    expect(running.result?.phases).toHaveLength(1);
    expect(running.result?.phases[0]?.samplesKbps).toHaveLength(3);
    expect(running.detail).toBe('Download 3 of 5 s');
    expect(running.progress).toBeCloseTo(0.3);
    advance(8_000);
    const done = await api.job(job.id);
    expect(done.state).toBe('done');
    const [download, upload] = done.result!.phases;
    expect([download?.direction, upload?.direction]).toEqual(['download', 'upload']);
    expect(download!.avgKbps).toBeGreaterThan(1000);
    expect(download!.steadyKbps).toBeGreaterThan(1200);
    expect(download!.steadyKbps).toBeLessThan(1500);
    expect(download!.steadyKbps).toBeGreaterThanOrEqual(download!.avgKbps);
    expect(download!.peakKbps).toBeGreaterThanOrEqual(download!.avgKbps);
    expect(done.result?.radio).toEqual({ modulation: 'OFDM MCS6, option 1', phyKbps: 2400 });
    expect(download!.lossPct).not.toBeNull();
    expect(download!.jitterMs).not.toBeNull();
  });

  it('tcp has no datagram figures; radio needs no VPN', async () => {
    const { api, advance } = bench(peer({ tunnelIp: null }));
    expect(await reason(api.start(peer().id, { mode: 'tcp', direction: 'upload', durationS: 5 }))).toBe('vpn_unavailable');
    const radio = await api.start(peer().id, { mode: 'radio', direction: 'upload', durationS: 5 });
    advance(6_500);
    const phase = (await api.job(radio.id)).result!.phases[0]!;
    expect(phase.lossPct).not.toBeNull();
    expect(phase.rateKbps).toBeGreaterThan(1000);
  });

  it('one test at a time, then a pause, and nothing for nodes out of range', async () => {
    const { api, advance } = bench();
    const job = await api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 5 });
    expect(await reason(api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 5 }))).toBe('test_busy');
    advance(10_000);
    expect((await api.job(job.id)).state).toBe('done');
    expect(await reason(api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 5 }))).toBe('test_wait');
    advance(20_000);
    expect(await reason(api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 50 }))).toBe('validation_failed');
    expect((await api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 5 })).state).toBe('running');
    const away = bench(peer({ online: false }));
    expect(await reason(away.api.start(peer().id, { mode: 'radio', direction: 'download', durationS: 5 }))).toBe('peer_unreachable');
  });

  it('a cancelled test keeps what it measured', async () => {
    const { api, advance } = bench();
    const job = await api.start(peer().id, { mode: 'udp', direction: 'download', durationS: 10 });
    advance(4_000);
    await api.cancel(job.id);
    advance(10_000);
    const cancelled = await api.job(job.id);
    expect(cancelled.state).toBe('cancelled');
    expect(cancelled.result?.phases[0]?.samplesKbps).toHaveLength(4);
    expect(await reason(api.cancel(job.id))).toBe('conflict');
  });
});
