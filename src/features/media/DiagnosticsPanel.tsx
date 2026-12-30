import { useMemo, useState, type ReactNode } from 'react';
import { Copy, Download } from 'lucide-react';
import type { MediaCapabilities, MediaSession } from '@/api';
import { isApiError } from '@/api';
import { useDevice, useMediaLog } from '@/data/queries';
import { copyText } from '@/lib/clipboard';
import { fileStamp, saveFile } from '@/lib/download';
import { formatBytes, formatClock, formatCount, formatDuration, formatRate } from '@/lib/format';
import { Button, KeyValues, LoadError, Notice, Panel, Segmented, Status } from '@/ui';
import { diagnose, lossUnits, mergeEntries, ORIGIN_NAMES, reportText, SILENT_MS, type LogEntry } from './diagnostics';
import type { PreviewStats } from './previewStats';
import styles from './MediaPage.module.css';

type Rows = Array<[string, ReactNode]>;

const LEVELS = { info: { tone: 'neutral', name: 'Info' }, warn: { tone: 'warn', name: 'Warning' }, error: { tone: 'danger', name: 'Error' } } as const;
const SHOW = [
  { value: 'all' as const, label: 'All' },
  { value: 'problems' as const, label: 'Problems' },
];

/** A count that should be zero: marked when it is not. */
const bad = (count: number, text = formatCount(count)) => (count > 0 ? <span className={styles.bad}>{text}</span> : text);
const ago = (ms: number | null) => (ms === null ? 'not yet' : ms < 1000 ? 'now' : `${formatDuration(ms / 1000)} ago`);
const share = (part: number, whole: number) => (part > 0 ? `${formatCount(part)} (${((part * 100) / Math.max(1, whole)).toFixed(1)} %)` : '0');

function inputRows(session: MediaSession): Rows {
  const { stats } = session;
  const units = lossUnits(session);
  const rows: Rows = [
    ['Last packet', (stats.silentMs ?? 0) > SILENT_MS ? <span className={styles.bad}>{ago(stats.silentMs)}</span> : ago(stats.silentMs)],
    ['Bitrate', formatRate(stats.inKbps * 1000)],
  ];
  if (stats.fps !== null) rows.push(['Frame rate', `${stats.fps.toFixed(1)} fps`]);
  if (stats.frames !== null) rows.push(['Frames', formatCount(stats.frames)]);
  if (stats.keyframes !== null && session.format === 'mpegts') rows.push(['Keyframes', formatCount(stats.keyframes)]);
  rows.push(['Packets', `${formatCount(stats.inPackets)}${stats.inBytes !== null ? ` · ${formatBytes(stats.inBytes)}` : ''}`]);
  if (stats.lost !== null) rows.push(['Lost packets', bad(stats.lost, share(stats.lost, units + stats.lost))]);
  rows.push(['Ignored packets', bad(stats.rejected)]);
  return rows;
}

function outputRows(output: MediaSession['outputs'][number]): Rows {
  const { stats } = output;
  if (!stats) return [['Address', output.address]];
  const rows: Rows = [
    ['Address', output.address],
    ['Bitrate', formatRate(stats.kbps * 1000)],
    ['Frames sent', formatCount(stats.frames)],
    ['Packets sent', `${formatCount(stats.packets)} · ${formatBytes(stats.bytes)}`],
  ];
  if (output.kind === 'peer') {
    rows.push(['Dropped, queue full', bad(stats.droppedFull)], ['Dropped, too late', bad(stats.droppedLate)]);
  }
  rows.push(['Send errors', bad(stats.errors)]);
  if (stats.lastError) rows.push(['Last error', stats.lastError]);
  return rows;
}

function previewRows(preview: PreviewStats, missed: number | null): Rows {
  return [
    ['Connection', preview.connected ? 'open' : <span className={styles.bad}>closed</span>],
    ['Video', preview.codec ? `${preview.codec}${preview.width ? ` · ${preview.width}×${preview.height}` : ''}` : 'not yet'],
    ['Last picture', ago(preview.pictureAgeMs)],
    ['Frame rate', `${preview.fps} fps`],
    ['Frames received', formatCount(preview.frames)],
    ['Frames shown', formatCount(preview.shown)],
    ['Damaged frames', bad(preview.damaged, share(preview.damaged, preview.frames))],
    ['Skipped to keyframe', bad(preview.skipped)],
    ['Decoder errors', bad(preview.decoderErrors)],
    ...(missed === null ? [] : [['Packets missed', bad(missed)] as [string, ReactNode]]),
  ];
}

function Group({ title, rows }: { title: string; rows: Rows }) {
  return (
    <section className={`${styles.group} num`}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <KeyValues rows={rows} />
    </section>
  );
}

interface DiagnosticsProps {
  session: MediaSession | null;
  capabilities: MediaCapabilities;
  preview: PreviewStats | null;
  browserLog: LogEntry[];
  /** A node's name for its id. */
  nodeName: (peerId: string) => string;
}

/** Where the stream gets to, in numbers, and what happened to it on the node and in this browser. */
export function DiagnosticsPanel({ session, capabilities, preview, browserLog, nodeName }: DiagnosticsProps) {
  const log = useMediaLog();
  const device = useDevice();
  const [show, setShow] = useState<'all' | 'problems'>('all');
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const entries = useMemo(() => mergeEntries(log.data?.events ?? [], browserLog), [log.data, browserLog]);
  const shown = show === 'all' ? entries : entries.filter((entry) => entry.level !== 'info');
  const finding = session ? diagnose(session, preview) : null;

  const report = () => reportText({ nowMs: Date.now(), version: device.data?.versions.hub ?? null, session, preview, capabilities, entries, browser: navigator.userAgent });
  async function onCopy() {
    setCopied(await copyText(report()).then(() => 'yes' as const, () => 'failed' as const));
    window.setTimeout(() => setCopied(null), 3000);
  }

  return (
    <Panel
      className={styles.wide}
      title="Diagnostics"
      actions={
        <div className={styles.actions}>
          <Button size="small" onClick={() => void onCopy()}>
            <Copy aria-hidden />
            {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Copying failed' : 'Copy report'}
          </Button>
          <Button size="small" aria-label="Download report" title="Download report" onClick={() => saveFile(new Blob([report()], { type: 'text/plain' }), `kaonic-media-${fileStamp(Date.now())}.txt`)}>
            <Download aria-hidden />
          </Button>
        </div>
      }
    >
      <div className={styles.diagnostics}>
        {session && finding ? (
          <Notice tone={finding.tone}>{finding.text}</Notice>
        ) : (
          <p className="muted">The log is kept after a stream stops. The numbers appear below it while one runs.</p>
        )}

        <div className={styles.logHead}>
          <h3 className={styles.groupTitle}>Log</h3>
          <Segmented label="Log entries to show" options={SHOW} value={show} onChange={setShow} />
        </div>
        {log.isError ? isApiError(log.error, 'not_found') ? <Notice>This node's hub is too old to keep a media log.</Notice> : <LoadError error={log.error} onRetry={() => void log.refetch()} /> : null}
        {shown.length === 0 ? (
          <p className="muted">{show === 'problems' && entries.length ? 'No warnings or errors.' : 'Nothing logged yet.'}</p>
        ) : (
          // Scrollable, so it can be reached and scrolled with the keyboard.
          <ol className={styles.log} tabIndex={0} aria-label="Media log, newest first">
            {shown.map((entry) => (
              <li key={entry.key} className={styles.entry} data-level={entry.level}>
                <time className="num" dateTime={new Date(entry.atMs).toISOString()}>
                  {formatClock(entry.atMs)}
                </time>
                <Status tone={LEVELS[entry.level].tone}>{LEVELS[entry.level].name}</Status>
                <span className={styles.origin}>{ORIGIN_NAMES[entry.origin]}</span>
                <span className={styles.message}>
                  {entry.message}
                  {entry.count > 1 ? <span className={styles.count}> ×{formatCount(entry.count)}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        )}

        {session ? (
          <div className={styles.groups}>
            <Group title={session.role === 'producer' ? 'From the source' : 'Received from the other node'} rows={inputRows(session)} />
            {session.outputs.map((output) => (
              <Group key={output.address} title={`Sent to ${output.kind === 'peer' && output.peerId ? nodeName(output.peerId) : 'a computer'}`} rows={outputRows(output)} />
            ))}
            {preview ? <Group title="Shown in this browser" rows={previewRows(preview, session.stats.previewMissed)} /> : null}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
