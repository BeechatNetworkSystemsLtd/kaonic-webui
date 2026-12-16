import { errorMessage, isApiError, type Role, type SpeedTestDirection, type SpeedTestInput, type SpeedTestJob, type SpeedTestMode, type SpeedTestPhase, type SpeedTestRadio, type SpeedTestResult } from '@/api';

/* What the speed test popup shows, worked out from the job. Pure, for the tests. */

export const MODES: ReadonlyArray<{ value: SpeedTestMode; label: string; hint: string }> = [
  { value: 'udp', label: 'UDP', hint: 'Datagrams over the mesh VPN, sped up until some get lost: speed, loss and jitter.' },
  { value: 'tcp', label: 'TCP', hint: 'A transfer over the mesh VPN, as apps and file copies see it.' },
  { value: 'radio', label: 'Radio', hint: 'Straight over the secure radio link, sped up the same way, without IP or the VPN: the link itself.' },
];

export const DIRECTIONS: ReadonlyArray<{ value: SpeedTestDirection; label: string }> = [
  { value: 'download', label: 'Download' },
  { value: 'upload', label: 'Upload' },
  { value: 'both', label: 'Both' },
];

export const DURATIONS: ReadonlyArray<{ value: number; label: string }> = [5, 10, 20].map((seconds) => ({ value: seconds, label: `${seconds} s` }));

export const DEFAULT_INPUT: SpeedTestInput = { mode: 'udp', direction: 'both', durationS: 10 };

/** 84.25 → { value: "84.3", unit: "kbit/s" }; 1520 → { value: "1.52", unit: "Mbit/s" }. */
export function speedParts(kbps: number): { value: string; unit: string } {
  if (kbps >= 1000) return { value: (kbps / 1000).toFixed(2), unit: 'Mbit/s' };
  return { value: kbps >= 100 ? Math.round(kbps).toString() : kbps.toFixed(1), unit: 'kbit/s' };
}

export function formatSpeed(kbps: number): string {
  const { value, unit } = speedParts(kbps);
  return `${value} ${unit}`;
}

export type Stage =
  | { kind: 'form' }
  | { kind: 'starting' }
  | { kind: 'running'; job: SpeedTestJob }
  | { kind: 'result'; job: SpeedTestJob }
  | { kind: 'stopped'; job: SpeedTestJob };

export function stageOf(starting: boolean, job: SpeedTestJob | null): Stage {
  if (starting) return { kind: 'starting' };
  if (!job) return { kind: 'form' };
  if (job.state === 'running') return { kind: 'running', job };
  if (job.state === 'done') return { kind: 'result', job };
  return { kind: 'stopped', job };
}

/** The direction running now, with its throughput this last second. */
export function current(job: SpeedTestJob): { phase: SpeedTestPhase | null; kbps: number | null } {
  const phase = job.result?.phases.at(-1) ?? null;
  return { phase, kbps: phase?.samplesKbps.at(-1) ?? null };
}

/** Whole seconds left, from the job's progress. */
export function secondsLeft(job: SpeedTestJob, input: SpeedTestInput): number {
  const total = input.durationS * (input.direction === 'both' ? 2 : 1);
  return Math.max(0, Math.ceil(total * (1 - job.progress)));
}

/** Why the test could not start, in plain words. */
export function startErrorText(error: unknown): string {
  if (!isApiError(error)) return errorMessage(error);
  switch (error.reason) {
    case 'peer_too_old':
      return 'This node runs an older hub without speed tests. Update its software first.';
    case 'not_admin_device':
      return 'Only the Kaonic Admin device can test its nodes.';
    case 'not_whitelisted':
      return 'Add this node to the whitelist first.';
    case 'peer_unreachable':
    case 'peer_timeout':
      return 'The node did not answer. It may be out of range.';
    case 'forbidden':
      return 'Only admins can run speed tests: they use airtime.';
    default:
      // The hub's own words: busy, try again in N s, VPN down, someone talking.
      return error.message;
  }
}

/** Why the button is off for this user and node; null when it is on. */
export function blockedReason(role: Role | null | undefined, online: boolean): string | null {
  if (role !== 'admin') return 'Only admins can run speed tests: they use airtime.';
  if (!online) return 'The node is out of range.';
  return null;
}

/** The figures a finished test leads with: each direction's steady speed, then the link's. */
export interface Summary {
  download: SpeedTestPhase | null;
  upload: SpeedTestPhase | null;
  /** Round trip before the test. */
  idleRttMs: number | null;
  /** Round trip while the test filled the link, the worse direction. */
  loadedRttMs: number | null;
  jitterMs: number | null;
  lossPct: number | null;
}

const worst = (values: ReadonlyArray<number | null>) => values.reduce<number | null>((top, value) => (value === null ? top : top === null ? value : Math.max(top, value)), null);

export function summaryOf(result: SpeedTestResult): Summary {
  const { phases } = result;
  return {
    download: phases.find((phase) => phase.direction === 'download') ?? null,
    upload: phases.find((phase) => phase.direction === 'upload') ?? null,
    idleRttMs: result.rttIdleMs,
    loadedRttMs: worst(phases.map((phase) => (phase.rttMs === null ? null : Math.round(phase.rttMs)))),
    jitterMs: worst(phases.map((phase) => phase.jitterMs)),
    lossPct: worst(phases.map((phase) => phase.lossPct)),
  };
}

/** What a screen reader hears when the test ends. */
export function announcement(result: SpeedTestResult): string {
  const summary = summaryOf(result);
  const parts = [
    summary.download ? `Download ${formatSpeed(summary.download.steadyKbps)}` : null,
    summary.upload ? `upload ${formatSpeed(summary.upload.steadyKbps)}` : null,
    summary.loadedRttMs !== null ? `round trip ${summary.loadedRttMs} ms` : null,
    summary.lossPct !== null ? `${summary.lossPct} % lost` : null,
  ].filter((part): part is string => part !== null);
  return parts.length ? `${parts.join(', ')}.` : 'Nothing was measured.';
}

/** "Radio: OFDM MCS6, option 1, about 2.4 Mbit/s PHY". */
export function radioText(radio: SpeedTestRadio | null): string | null {
  if (!radio) return null;
  return `Radio: ${radio.modulation}${radio.phyKbps ? `, about ${formatSpeed(radio.phyKbps)} PHY` : ''}`;
}

/* ── the speedometer ── */

/** The dial's marks, kbit/s: spaced evenly, so the low speeds of a radio link get room. */
export const GAUGE_TICKS: readonly number[] = [0, 50, 100, 250, 500, 1000, 2000, 5000];
/** The dial sweeps this many degrees, from lower left to lower right. */
export const GAUGE_SWEEP = 240;

/** Where `kbps` sits on the dial, 0..1: straight between the two marks around it. */
export function gaugeFraction(kbps: number): number {
  const last = GAUGE_TICKS.length - 1;
  if (!(kbps > 0)) return 0;
  if (kbps >= GAUGE_TICKS[last]!) return 1;
  const above = GAUGE_TICKS.findIndex((tick) => tick > kbps);
  const low = GAUGE_TICKS[above - 1]!;
  const high = GAUGE_TICKS[above]!;
  return (above - 1 + (kbps - low) / (high - low)) / last;
}

/** A mark's label: kbit/s below 1000, Mbit/s from there ("1M"). */
export function tickLabel(kbps: number): string {
  return kbps >= 1000 ? `${kbps / 1000}M` : `${kbps}`;
}

/** The point at `fraction` of the dial, on a circle of `radius` round 0,0 (y down). */
export function gaugePoint(fraction: number, radius: number): { x: number; y: number } {
  const degrees = 90 + GAUGE_SWEEP / 2 - GAUGE_SWEEP * Math.min(1, Math.max(0, fraction));
  const radians = (degrees * Math.PI) / 180;
  return { x: round(radius * Math.cos(radians)), y: round(-radius * Math.sin(radians)) };
}

/** An SVG path along the dial from `from` to `to` (fractions). */
export function gaugeArc(from: number, to: number, radius: number): string {
  const start = gaugePoint(from, radius);
  const end = gaugePoint(to, radius);
  const large = (to - from) * GAUGE_SWEEP > 180 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${large} 1 ${end.x} ${end.y}`;
}

/** The line and the filled area under it for `samples` in a `width` × `height` box. */
export function areaPaths(samples: readonly number[], width: number, height: number): { line: string; area: string } {
  const points = sparkline(samples, width, height);
  if (!points || samples.length < 2) return { line: '', area: '' };
  const line = `M ${points.split(' ').join(' L ')}`;
  return { line, area: `${line} L ${width},${height} L 0,${height} Z` };
}

/** The colour of each direction, as traffic is drawn elsewhere: received ↓ blue, sent ↑ yellow. */
export const DIRECTION_COLORS: Record<SpeedTestPhase['direction'], string> = { download: 'var(--series-rx)', upload: 'var(--series-tx)' };

/** SVG polyline points for `samples` in a `width` × `height` box, the top at the largest. */
export function sparkline(samples: readonly number[], width: number, height: number): string {
  if (samples.length === 0) return '';
  const top = Math.max(...samples, 1);
  const step = samples.length > 1 ? width / (samples.length - 1) : 0;
  return samples.map((sample, index) => `${round(index * step)},${round(height - (Math.max(0, sample) / top) * height)}`).join(' ');
}

const round = (value: number) => Math.round(value * 10) / 10;

export const DIRECTION_NAMES: Record<SpeedTestPhase['direction'], string> = { download: 'Download', upload: 'Upload' };
