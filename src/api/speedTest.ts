/* ── speed test between the admin device and one of its nodes ── */

/**
 * - `udp`: datagrams over the mesh VPN; the rate climbs fast until data starts getting lost.
 * - `tcp`: one TCP connection over the mesh VPN, as an app would see it.
 * - `radio`: the same climb straight over the secure radio link, without IP or the VPN.
 */
export type SpeedTestMode = 'udp' | 'tcp' | 'radio';
/** Seen from this device: download is node → here. `both` runs download, then upload. */
export type SpeedTestDirection = 'download' | 'upload' | 'both';

export interface SpeedTestInput {
  mode: SpeedTestMode;
  direction: SpeedTestDirection;
  /** Per direction: 1 to 30. */
  durationS: number;
  /** UDP only: a fixed rate instead of the climb. */
  rateKbps?: number | null;
}

/** One direction's figures. Loss, jitter and packets are for UDP and radio only. */
export interface SpeedTestPhase {
  direction: 'download' | 'upload';
  durationS: number;
  bytes: number;
  /** The headline: what the link sustained once the sender found its rate (the last 60 % of the samples). */
  steadyKbps: number;
  avgKbps: number;
  peakKbps: number;
  /** One per second, as the test ran. */
  samplesKbps: number[];
  lossPct: number | null;
  jitterMs: number | null;
  outOfOrder: number | null;
  packetsSent: number | null;
  packetsReceived: number | null;
  /** TCP, when the node's kernel tells. */
  retransmits: number | null;
  /** Round trip while the test ran. */
  rttMs: number | null;
  rttMaxMs: number | null;
  /** UDP and radio: the rate the sender settled at. */
  rateKbps: number | null;
}

export interface SpeedTestRadio {
  /** "OFDM MCS6, option 1". */
  modulation: string;
  /** The PHY bit rate; data gets through at about half of it. */
  phyKbps: number | null;
}

export interface SpeedTestResult {
  mode: SpeedTestMode;
  nodeId: string;
  /** Per direction, as asked. */
  durationS: number;
  /** The link's round trip before the test. */
  rttIdleMs: number | null;
  /** The mesh radio as configured, to compare with; null when unknown. */
  radio: SpeedTestRadio | null;
  /** The directions measured so far; the last one may still be running. */
  phases: SpeedTestPhase[];
  /** Why it stopped early (`ptt_active`, `link_slow`, …), in words too. */
  stopped: string | null;
  stoppedText: string | null;
}

export interface SpeedTestJob {
  id: string;
  nodeId: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  /** 0..1. */
  progress: number;
  detail: string;
  /** Grows while the test runs; kept when it fails or is cancelled. */
  result: SpeedTestResult | null;
  error: { reason: string; message: string } | null;
  /** Unix seconds. */
  createdTs: number;
}
