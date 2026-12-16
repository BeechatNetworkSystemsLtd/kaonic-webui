import type { HubApi } from '../client';
import type { SpeedTestJob, SpeedTestPhase, SpeedTestResult } from '../speedTest';
import type { RequestOptions } from './request';

/*
 * `POST /peers/{peer_id}/speed-test` and its job. The request waits for the node to agree,
 * which can take a few radio round trips.
 */

const START_TIMEOUT_MS = 40_000;

interface WirePhase {
  direction: 'download' | 'upload';
  duration_s: number;
  bytes: number;
  /** `steady` is missing from older hubs. */
  throughput_kbps: { steady?: number; avg: number; peak: number };
  samples_kbps: number[];
  loss_pct: number | null;
  jitter_ms: number | null;
  out_of_order: number | null;
  packets: { sent: number | null; received: number } | null;
  retransmits: number | null;
  rtt_ms: number | null;
  rtt_max_ms: number | null;
  rate_kbps: number | null;
}

export interface WireSpeedTestResult {
  mode: SpeedTestResult['mode'];
  peer_id: string;
  duration_s: number;
  rtt_idle_ms: number | null;
  radio?: { modulation: string; phy_kbps: number | null } | null;
  phases: WirePhase[];
  stopped: string | null;
  stopped_text: string | null;
}

export interface WireSpeedTestJob {
  id: string;
  kind: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  node_id: string | null;
  progress: number | null;
  detail: string | null;
  result: WireSpeedTestResult | null;
  error: { code: string; message: string } | null;
  created_ts: number;
}

const toPhase = (wire: WirePhase): SpeedTestPhase => ({
  direction: wire.direction,
  durationS: wire.duration_s,
  bytes: wire.bytes,
  steadyKbps: wire.throughput_kbps.steady ?? wire.throughput_kbps.avg,
  avgKbps: wire.throughput_kbps.avg,
  peakKbps: wire.throughput_kbps.peak,
  samplesKbps: wire.samples_kbps ?? [],
  lossPct: wire.loss_pct,
  jitterMs: wire.jitter_ms,
  outOfOrder: wire.out_of_order,
  packetsSent: wire.packets?.sent ?? null,
  packetsReceived: wire.packets?.received ?? null,
  retransmits: wire.retransmits,
  rttMs: wire.rtt_ms,
  rttMaxMs: wire.rtt_max_ms,
  rateKbps: wire.rate_kbps,
});

export const toSpeedTestResult = (wire: WireSpeedTestResult): SpeedTestResult => ({
  mode: wire.mode,
  nodeId: wire.peer_id,
  durationS: wire.duration_s,
  rttIdleMs: wire.rtt_idle_ms,
  radio: wire.radio ? { modulation: wire.radio.modulation, phyKbps: wire.radio.phy_kbps } : null,
  phases: (wire.phases ?? []).map(toPhase),
  stopped: wire.stopped,
  stoppedText: wire.stopped_text,
});

export const toSpeedTestJob = (wire: WireSpeedTestJob): SpeedTestJob => ({
  id: wire.id,
  nodeId: wire.node_id ?? '',
  state: wire.state === 'queued' ? 'running' : wire.state,
  progress: wire.state === 'done' ? 1 : (wire.progress ?? 0),
  detail: wire.detail ?? '',
  result: wire.result && Array.isArray(wire.result.phases) ? toSpeedTestResult(wire.result) : null,
  error: wire.error ? { reason: wire.error.code, message: wire.error.message } : null,
  createdTs: wire.created_ts,
});

const enc = encodeURIComponent;

export function createHttpSpeedTest(
  get: <T>(url: string) => Promise<T>,
  write: <T>(method: string, url: string, body?: unknown, options?: RequestOptions) => Promise<T>,
): HubApi['speedTest'] {
  return {
    async start(nodeId, input) {
      const body = { mode: input.mode, direction: input.direction, duration_s: input.durationS, ...(input.rateKbps ? { rate_kbps: input.rateKbps } : {}) };
      return toSpeedTestJob(await write<WireSpeedTestJob>('POST', `/peers/${enc(nodeId)}/speed-test`, body, { timeoutMs: START_TIMEOUT_MS }));
    },
    job: async (id) => toSpeedTestJob(await get<WireSpeedTestJob>(`/jobs/${enc(id)}`)),
    async cancel(id) {
      await write<unknown>('DELETE', `/jobs/${enc(id)}`);
    },
  };
}
