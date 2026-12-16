import { describe, expect, it } from 'vitest';
import { createHttpSpeedTest, toSpeedTestJob, type WireSpeedTestJob } from './speedTest';

const wire: WireSpeedTestJob = {
  id: '0011aabb',
  kind: 'speed_test',
  state: 'running',
  node_id: 'ab'.repeat(16),
  progress: 0.4,
  detail: 'Download 4 of 10 s',
  result: {
    mode: 'udp',
    peer_id: 'ab'.repeat(16),
    duration_s: 10,
    rtt_idle_ms: 380,
    radio: { modulation: 'OFDM MCS6, option 1', phy_kbps: 2400 },
    phases: [
      {
        direction: 'download',
        duration_s: 4,
        bytes: 40_000,
        throughput_kbps: { steady: 88.8, avg: 80, peak: 92.5 },
        samples_kbps: [61, 92.5, 85],
        loss_pct: 1.2,
        jitter_ms: 14.2,
        out_of_order: 1,
        packets: { sent: 55, received: 54 },
        retransmits: null,
        rtt_ms: 512.3,
        rtt_max_ms: 900,
        rate_kbps: 96,
      },
    ],
    stopped: null,
    stopped_text: null,
  },
  error: null,
  created_ts: 1_800_000_000,
};

describe('speed test over HTTP', () => {
  it('converts the job and its growing result', () => {
    const job = toSpeedTestJob(wire);
    expect(job).toMatchObject({ id: '0011aabb', state: 'running', progress: 0.4, detail: 'Download 4 of 10 s', error: null });
    expect(job.result).toMatchObject({ mode: 'udp', rttIdleMs: 380, radio: { modulation: 'OFDM MCS6, option 1', phyKbps: 2400 }, stopped: null });
    expect(job.result?.phases[0]).toEqual({
      direction: 'download',
      durationS: 4,
      bytes: 40_000,
      steadyKbps: 88.8,
      avgKbps: 80,
      peakKbps: 92.5,
      samplesKbps: [61, 92.5, 85],
      lossPct: 1.2,
      jitterMs: 14.2,
      outOfOrder: 1,
      packetsSent: 55,
      packetsReceived: 54,
      retransmits: null,
      rttMs: 512.3,
      rttMaxMs: 900,
      rateKbps: 96,
    });
  });

  it('a queued job is running, a failed one carries its reason, an odd result is dropped', () => {
    expect(toSpeedTestJob({ ...wire, state: 'queued', progress: null, result: null }).state).toBe('running');
    const failed = toSpeedTestJob({ ...wire, state: 'failed', error: { code: 'test_stopped', message: 'Stopped: someone started talking on push-to-talk.' } });
    expect(failed.error).toEqual({ reason: 'test_stopped', message: 'Stopped: someone started talking on push-to-talk.' });
    expect(failed.result?.phases).toHaveLength(1);
    expect(toSpeedTestJob({ ...wire, result: { ...wire.result!, phases: undefined as never } }).result).toBeNull();
  });

  it('an older hub without the steady figure or the radio shows its average', () => {
    const phase = { ...wire.result!.phases[0]!, throughput_kbps: { avg: 80, peak: 92.5 } };
    const old = toSpeedTestJob({ ...wire, result: { ...wire.result!, radio: undefined, phases: [phase] } });
    expect(old.result?.radio).toBeNull();
    expect(old.result?.phases[0]?.steadyKbps).toBe(80);
  });

  it('posts the choice to the node and waits long enough for it to agree', async () => {
    const calls: unknown[][] = [];
    const speedTest = createHttpSpeedTest(
      async <T,>(url: string) => (calls.push(['GET', url]), wire as T),
      async <T,>(method: string, url: string, body?: unknown, options?: unknown) => (calls.push([method, url, body, options]), wire as T),
    );
    await speedTest.start('ab'.repeat(16), { mode: 'radio', direction: 'both', durationS: 5 });
    await speedTest.start('ab'.repeat(16), { mode: 'udp', direction: 'upload', durationS: 10, rateKbps: 64 });
    await speedTest.cancel('0011aabb');
    await speedTest.job('0011aabb');
    expect(calls).toEqual([
      ['POST', `/peers/${'ab'.repeat(16)}/speed-test`, { mode: 'radio', direction: 'both', duration_s: 5 }, { timeoutMs: 40_000 }],
      ['POST', `/peers/${'ab'.repeat(16)}/speed-test`, { mode: 'udp', direction: 'upload', duration_s: 10, rate_kbps: 64 }, { timeoutMs: 40_000 }],
      ['DELETE', '/jobs/0011aabb', undefined, undefined],
      ['GET', '/jobs/0011aabb'],
    ]);
  });
});
