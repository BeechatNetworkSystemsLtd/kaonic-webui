import type { MediaCapabilities, MediaEvent, MediaEventLevel, MediaSession } from '@/api';
import { NO_PICTURE_MS, type PreviewStats } from './previewStats';

/** One line of the log on the page: from the node, or from this browser's preview. */
export interface LogEntry {
  key: string;
  atMs: number;
  level: MediaEventLevel;
  origin: MediaEvent['origin'] | 'browser';
  message: string;
  count: number;
}

export const ORIGIN_NAMES: Record<LogEntry['origin'], string> = {
  stream: 'Stream',
  gstreamer: 'GStreamer',
  preview: 'Preview',
  browser: 'Browser',
};

/** Longer silence than this is a stream that stopped. */
export const SILENT_MS = 3000;
const LOSS_WARN = 0.02;

/** Both logs as one, newest first. */
export function mergeEntries(node: MediaEvent[], browser: LogEntry[]): LogEntry[] {
  const all = [...node.map(({ id, ...event }) => ({ ...event, key: `node-${id}` })), ...browser];
  // Entries of the same moment stay in the order they came, so reversing after a stable sort is right.
  return all.sort((a, b) => a.atMs - b.atMs).reverse();
}

export interface Finding {
  tone: 'neutral' | 'warn' | 'danger';
  text: string;
}

const percent = (part: number, whole: number) => `${((part * 100) / Math.max(1, whole)).toFixed(1)} %`;

/** Packets in the unit that losses are counted in: MPEG-TS packets, or datagrams. */
export const lossUnits = (session: MediaSession) => (session.format === 'mpegts' && session.stats.inBytes !== null ? Math.round(session.stats.inBytes / 188) : session.stats.inPackets);

/** The first place, from the source to this browser's screen, where the stream does not get through. */
export function diagnose(session: MediaSession, preview: PreviewStats | null): Finding {
  const { stats } = session;
  const producer = session.role === 'producer';
  if (session.state === 'ended') return { tone: 'neutral', text: 'The file played to its end.' };
  if (session.state === 'failed') return { tone: 'danger', text: 'GStreamer failed and is started again every few seconds. The log has its messages.' };
  if (stats.silentMs === null && stats.inPackets === 0) return { tone: 'neutral', text: producer ? 'Waiting for the first video from the source.' : 'Waiting for the other node: nothing has arrived yet.' };
  if ((stats.silentMs ?? 0) > SILENT_MS) {
    const seconds = Math.round((stats.silentMs ?? 0) / 1000);
    return { tone: 'danger', text: producer ? `The source has given no video for ${seconds} s.` : `Nothing has arrived from the other node for ${seconds} s.` };
  }
  const failing = session.outputs.find((output) => output.stats && output.stats.errors > 0 && output.stats.kbps === 0);
  if (failing) return { tone: 'danger', text: `Sending to ${failing.address} fails: ${failing.stats?.lastError ?? 'unknown error'}.` };
  if (preview && !preview.connected) return { tone: 'warn', text: 'The stream runs, but this browser is not connected to its preview.' };
  if (preview && preview.dataAgeMs !== null && preview.dataAgeMs < 2000 && preview.blankMs > NO_PICTURE_MS) {
    return { tone: 'danger', text: 'The stream reaches this browser, but it shows no picture. The log says why.' };
  }
  const slow = session.outputs.find((output) => output.stats && output.stats.droppedFull + output.stats.droppedLate > (output.stats.packets + output.stats.droppedFull + output.stats.droppedLate) * LOSS_WARN);
  if (slow?.stats) {
    const dropped = slow.stats.droppedFull + slow.stats.droppedLate;
    return { tone: 'warn', text: `${percent(dropped, dropped + slow.stats.packets)} of the packets to ${slow.address} were not sent: the stream is faster than the radio may take it. Use a lower bitrate, size or frame rate.` };
  }
  const units = lossUnits(session);
  if (stats.lost !== null && stats.lost > (units + stats.lost) * LOSS_WARN) {
    return { tone: 'warn', text: `${percent(stats.lost, units + stats.lost)} of the packets were lost ${producer ? 'inside this node' : 'on the way here'}. Each loss freezes the picture until the next keyframe.` };
  }
  return { tone: 'neutral', text: 'The stream runs, and no problem is seen right now.' };
}

/** Everything on the page as text, to send along with a problem. */
export function reportText(input: { nowMs: number; version: string | null; session: MediaSession | null; preview: PreviewStats | null; capabilities: MediaCapabilities; entries: LogEntry[]; browser: string }): string {
  const time = (ms: number) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');
  return [
    `Kaonic media report, ${time(input.nowMs)} UTC`,
    `Hub: ${input.version ?? 'unknown'}`,
    `Browser: ${input.browser}`,
    '',
    'Finding: ' + (input.session ? diagnose(input.session, input.preview).text : 'No stream runs.'),
    '',
    'Session: ' + JSON.stringify(input.session, null, 2),
    '',
    'Preview: ' + JSON.stringify(input.preview, null, 2),
    '',
    'Cameras: ' + JSON.stringify(input.capabilities.cameras),
    '',
    'Log, newest first (UTC):',
    ...input.entries.map((entry) => `${time(entry.atMs)}  ${entry.level.padEnd(5)}  ${ORIGIN_NAMES[entry.origin].padEnd(9)}  ${entry.message}${entry.count > 1 ? ` (${entry.count} times)` : ''}`),
    '',
  ].join('\n');
}
