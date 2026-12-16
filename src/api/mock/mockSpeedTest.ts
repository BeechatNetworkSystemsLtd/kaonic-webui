import type { HubApi } from '../client';
import type { SpeedTestInput, SpeedTestJob, SpeedTestPhase, SpeedTestRadio } from '../speedTest';
import type { Peer } from '../types';
import { ApiError } from '../errors';

/*
 * The mock's speed tests: figures follow the clock, like a test on the boards. The mock radio
 * runs OFDM MCS6 option 1 (2.4 Mbit/s PHY); a direct link moves about 1.4 Mbit/s of data,
 * halved for each further hop. UDP and radio start at half the PHY rate and reach the link's
 * capacity within a second or two; TCP grows its window a little slower and keeps below it.
 * One test at a time, at most one every 30 s.
 */

export const MOCK_RADIO: SpeedTestRadio = { modulation: 'OFDM MCS6, option 1', phyKbps: 2400 };

const EVERY_MS = 30_000;
const DATAGRAM_BYTES = 760;

interface Running {
  job: SpeedTestJob;
  input: SpeedTestInput;
  startedMs: number;
  capacityKbps: number;
  hops: number;
  /** When it was cancelled. */
  stoppedMs: number | null;
}

type Authed = <A extends unknown[], R>(handler: (...args: A) => R) => (...args: A) => Promise<R>;

/** A repeatable wobble in -1..1 for second `index`. */
const wobble = (index: number, seed: number) => Math.sin(index * 2.3 + seed) * 0.6 + Math.sin(index * 5.1 + seed * 3) * 0.4;
const round1 = (value: number) => Math.round(value * 10) / 10;

export function capacityKbps(mode: SpeedTestInput['mode'], hops: number): number {
  const radio = 1400 / 2 ** Math.max(0, hops - 1);
  return mode === 'radio' ? radio : mode === 'udp' ? radio * 0.95 : radio * 0.85;
}

/** The mean of the last 60 % of the samples, as the hub reports it. */
export function steadyKbps(samples: readonly number[]): number | null {
  const tail = samples.slice(Math.floor((samples.length * 2) / 5));
  return tail.length ? round1(tail.reduce((sum, sample) => sum + sample, 0) / tail.length) : null;
}

function phaseOf(test: Running, index: number, elapsedS: number): SpeedTestPhase {
  const { input, capacityKbps: capacity, hops } = test;
  const direction = input.direction === 'both' ? (index === 0 ? 'download' : 'upload') : input.direction;
  const ran = Math.max(0, Math.min(input.durationS, elapsedS));
  const samples = Array.from({ length: Math.floor(ran) }, (_, second) => {
    // The first second or two climb to the link's capacity.
    const start = input.mode === 'tcp' ? 0.35 : Math.min(1, (MOCK_RADIO.phyKbps! / 2) / capacity);
    const climb = input.rateKbps ? 1 : Math.min(1, start + second * (input.mode === 'tcp' ? 0.3 : 0.5));
    const ceiling = input.mode === 'udp' && input.rateKbps ? Math.min(input.rateKbps, capacity) : capacity;
    return round1(ceiling * climb * (1 + 0.08 * wobble(second, index + hops)));
  });
  const bytes = Math.round((samples.reduce((sum, sample) => sum + sample, 0) * 1000) / 8);
  const avg = ran > 0 ? round1((bytes * 8) / 1000 / Math.max(ran, 1)) : 0;
  const datagrams = input.mode !== 'tcp';
  const received = Math.round(bytes / DATAGRAM_BYTES);
  const lossPct = input.mode === 'udp' ? 1.6 * hops : 0.7 * hops;
  const rtt = 320 * hops + 140;
  return {
    direction,
    durationS: round1(ran),
    bytes,
    steadyKbps: steadyKbps(samples) ?? avg,
    avgKbps: avg,
    peakKbps: samples.length ? Math.max(...samples) : avg,
    samplesKbps: samples,
    lossPct: datagrams ? lossPct : null,
    jitterMs: datagrams ? round1(18 * hops + 6) : null,
    outOfOrder: datagrams ? hops - 1 : null,
    packetsSent: datagrams ? Math.round(received / (1 - lossPct / 100)) : null,
    packetsReceived: datagrams ? received : null,
    retransmits: input.mode === 'tcp' ? Math.round(ran * hops * 1.5) : null,
    rttMs: rtt,
    rttMaxMs: datagrams ? Math.round(rtt * 1.6) : null,
    rateKbps: input.mode === 'tcp' ? null : round1(input.rateKbps ?? capacity * 0.97),
  };
}

export function createMockSpeedTest(authed: Authed, managed: (id: string) => Peer, now: () => number = Date.now): HubApi['speedTest'] {
  const tests = new Map<string, Running>();
  let lastStartMs = -Infinity;

  function view(test: Running): SpeedTestJob {
    const at = test.stoppedMs ?? now();
    const elapsedS = (at - test.startedMs) / 1000;
    const directions = test.input.direction === 'both' ? 2 : 1;
    const totalS = test.input.durationS * directions;
    const phases: SpeedTestPhase[] = [];
    for (let index = 0; index < directions && elapsedS > index * test.input.durationS; index++) {
      phases.push(phaseOf(test, index, elapsedS - index * test.input.durationS));
    }
    const cancelled = test.stoppedMs !== null;
    const done = !cancelled && elapsedS >= totalS + 1;
    const current = phases.at(-1)?.direction ?? 'download';
    const job = test.job;
    job.state = cancelled ? 'cancelled' : done ? 'done' : 'running';
    job.progress = done ? 1 : Math.min(1, elapsedS / totalS);
    job.detail = cancelled ? 'Cancelled' : done ? '' : elapsedS >= totalS ? "Collecting the node's figures" : `${current === 'download' ? 'Download' : 'Upload'} ${Math.round(Math.min(test.input.durationS, elapsedS % test.input.durationS || test.input.durationS))} of ${test.input.durationS} s`;
    job.result = {
      mode: test.input.mode,
      nodeId: job.nodeId,
      durationS: test.input.durationS,
      rttIdleMs: 280 * test.hops + 90,
      radio: MOCK_RADIO,
      phases,
      stopped: cancelled ? 'cancelled' : null,
      stoppedText: cancelled ? 'Cancelled.' : null,
    };
    job.error = cancelled ? { reason: 'cancelled', message: 'Cancelled.' } : null;
    return job;
  }

  const running = () => [...tests.values()].some((test) => view(test).state === 'running');

  return {
    start: authed((nodeId: string, input: SpeedTestInput): SpeedTestJob => {
      const peer = managed(nodeId);
      if (!Number.isInteger(input.durationS) || input.durationS < 1 || input.durationS > 30) {
        throw new ApiError('validation_failed', 'Check the highlighted fields.', { duration_s: 'Use 1 to 30 seconds.' });
      }
      if (!peer.online) throw new ApiError('unavailable', 'This node has no secure link to this device right now. Try again in a minute.', {}, 'peer_unreachable');
      if (input.mode !== 'radio' && !peer.tunnelIp) {
        throw new ApiError('unavailable', 'The mesh VPN does not reach this node yet. Try again in a minute, or try the radio test.', {}, 'vpn_unavailable');
      }
      if (running()) throw new ApiError('conflict', 'A speed test is already running on this device. Wait for it to finish.', {}, 'test_busy');
      const wait = Math.ceil((lastStartMs + EVERY_MS - now()) / 1000);
      if (wait > 0) {
        throw new ApiError('rate_limited', `This device ran a speed test moments ago. Tests are spaced out to keep the radio free: try again in ${wait} s.`, {}, 'test_wait');
      }
      lastStartMs = now();
      const hops = peer.hops ?? 1;
      const job: SpeedTestJob = { id: Math.random().toString(16).slice(2, 18), nodeId, state: 'running', progress: 0, detail: 'Starting', result: null, error: null, createdTs: Math.floor(now() / 1000) };
      const test: Running = { job, input, startedMs: now(), capacityKbps: capacityKbps(input.mode, hops), hops, stoppedMs: null };
      tests.set(job.id, test);
      return view(test);
    }),
    job: authed((id: string): SpeedTestJob => {
      const test = tests.get(id);
      if (!test) throw new ApiError('not_found', 'No such job.');
      return view(test);
    }),
    cancel: authed((id: string): void => {
      const test = tests.get(id);
      if (!test) throw new ApiError('not_found', 'No such job.');
      if (view(test).state !== 'running') throw new ApiError('conflict', 'This job has ended already.');
      test.stoppedMs = now();
    }),
  };
}
