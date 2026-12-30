import { describe, expect, it } from 'vitest';
import type { MediaCapabilities, MediaSession } from '@/api';
import { diagnose, mergeEntries, reportText, type LogEntry } from './diagnostics';
import { emptyPreviewStats } from './previewStats';

const session: MediaSession = {
  state: 'running',
  role: 'producer',
  source: { kind: 'camera', device: '/dev/video10', width: 640, height: 360, fps: 15, codec: 'h265', encoder: 'camera' },
  outputs: [{ kind: 'peer', peerId: 'ab', address: '10.77.0.2:5600', stats: { packets: 1000, bytes: 1, frames: 1, kbps: 300, droppedFull: 0, droppedLate: 0, errors: 0, lastError: null } }],
  format: 'mpegts',
  startedAt: 0,
  stats: { inPackets: 1000, inBytes: 1_316_000, inKbps: 300, fps: 15, frames: 100, keyframes: 4, lost: 0, silentMs: 50, sentPackets: 0, dropped: 0, rejected: 0, sendErrors: 0, previews: 1, previewMissed: 0 },
  error: null,
};
const output = session.outputs[0]!;
const preview = { ...emptyPreviewStats(), connected: true, dataAgeMs: 10, pictureAgeMs: 60 };

describe('media diagnostics', () => {
  it('sees no problem in a healthy stream', () => {
    expect(diagnose(session, preview).tone).toBe('neutral');
    // Nothing is known about loss and silence on an older hub.
    expect(diagnose({ ...session, stats: { ...session.stats, lost: null, silentMs: null } }, null).tone).toBe('neutral');
  });

  it('names the first place where the stream breaks', () => {
    const silent = { ...session, stats: { ...session.stats, silentMs: 12_000 } };
    expect(diagnose(silent, preview).text).toContain('no video for 12 s');
    expect(diagnose({ ...session, outputs: [{ ...output, stats: { ...output.stats!, kbps: 0, errors: 3, lastError: 'Network is unreachable' } }] }, preview).text).toContain('Network is unreachable');
    expect(diagnose({ ...session, outputs: [{ ...output, stats: { ...output.stats!, droppedLate: 500 } }] }, preview).text).toContain('33.3 %');
    expect(diagnose({ ...session, role: 'consumer', stats: { ...session.stats, lost: 1000 } }, preview).text).toContain('12.5 % of the packets were lost on the way here');
    expect(diagnose(session, { ...preview, blankMs: 9000 }).text).toContain('shows no picture');
  });

  it('puts both logs in one, newest first, and in the report', () => {
    const browser: LogEntry[] = [{ key: 'browser-1', atMs: 2000, level: 'warn', origin: 'browser', message: 'closed', count: 1 }];
    const entries = mergeEntries(
      [
        { id: 1, atMs: 1000, level: 'info', origin: 'stream', message: 'started', count: 1 },
        { id: 2, atMs: 3000, level: 'error', origin: 'gstreamer', message: 'busy', count: 4 },
      ],
      browser,
    );
    expect(entries.map((entry) => entry.message)).toEqual(['busy', 'closed', 'started']);
    const text = reportText({ nowMs: 0, version: '0.4.5', session, preview, capabilities: { cameras: [] } as unknown as MediaCapabilities, entries, browser: 'Test' });
    expect(text).toContain('1970-01-01 00:00:03.000  error  GStreamer  busy (4 times)');
    expect(text).toContain('"pictureAgeMs": 60');
  });
});
