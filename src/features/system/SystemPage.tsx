import { useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { errorMessage } from '@/api';
import { useAuthState, useDevice, useDownloadLogs, useDownloadTelemetry, useEventLog, useFactoryReset, useMetrics, useRadioStats, useReboot, useSetTelemetry, useSystemReport, useTelemetry } from '@/data/queries';
import { fileStamp, saveFile } from '@/lib/download';
import { BAND_NAMES } from '@/features/radio/bands';
import { formatBytes, formatCount, formatDuration, formatMegabytes } from '@/lib/format';
import { Page, PanelGrid } from '@/shell/Page';
import { Button, Dialog, Field, Input, KeyValues, LoadError, Meter, Notice, Panel, Skeleton } from '@/ui';
import { SoftwarePanel } from './SoftwarePanel';
import { OsPanel } from './UpdateOs';
import { PagesPanel } from './PagesPanel';
import { DeviceClock } from './DeviceClock';
import styles from './SystemPage.module.css';

export default function SystemPage() {
  const admin = useAuthState().data?.role === 'admin';
  return (
    <Page title="System" description="Device details, software and maintenance.">
      <PanelGrid min={340} stretch>
        <DevicePanel admin={admin} />
        <HealthPanel />
      </PanelGrid>
      <OsPanel admin={admin} />
      <PagesPanel admin={admin} />
      {admin ? <SoftwarePanel /> : null}
      <MaintenancePanel admin={admin} />
    </Page>
  );
}

function DevicePanel({ admin }: { admin: boolean }) {
  const device = useDevice();
  return (
    <Panel title="This device">
      {device.isPending ? <Skeleton lines={5} /> : device.isError ? <LoadError error={device.error} onRetry={() => void device.refetch()} /> : (
        <KeyValues
          rows={[
            ['Codename', <span className="mono">{device.data.codename}</span>],
            ['Model', device.data.model],
            ['Serial', <span className="mono">{device.data.serial}</span>],
            ['Hostname', <span className="mono">{device.data.hostname}.local</span>],
            ['Identity', <span className="mono">{device.data.identityHash}</span>],
            ['Radio modules', device.data.radioModules],
            ['Time', <DeviceClock admin={admin} />],
            ['Uptime', formatDuration(device.data.uptimeSecs)],
            ['Hub', device.data.versions.hub],
            ['Web UI', device.data.versions.webui ?? '–'],
          ]}
        />
      )}
    </Panel>
  );
}

function HealthPanel() {
  const metrics = useMetrics();
  // The mesh radio: the first band that carries anything.
  const radio = useRadioStats().data?.find((band) => band.rxFrames + band.txFrames > 0);
  return (
    <Panel title="Device health">
      {metrics.isPending ? <Skeleton /> : metrics.isError ? <LoadError error={metrics.error} onRetry={() => void metrics.refetch()} /> : (
        <div className={styles.maintenance}>
          <Meter label="Processor" value={metrics.data.cpuPercent / 100} text={`${metrics.data.cpuPercent}%`} />
          <Meter
            label="Memory"
            value={metrics.data.ramUsedMb / metrics.data.ramTotalMb}
            text={`${formatMegabytes(metrics.data.ramUsedMb)} of ${formatMegabytes(metrics.data.ramTotalMb)}`}
          />
          <Meter
            label="Storage"
            value={1 - metrics.data.fsFreeMb / metrics.data.fsTotalMb}
            text={`${formatMegabytes(metrics.data.fsFreeMb)} free of ${formatMegabytes(metrics.data.fsTotalMb)}`}
          />
          {radio ? (
            <KeyValues
              rows={[
                ['Radio', BAND_NAMES[radio.band]],
                ['Packets', <span className="num">{`↓ ${formatCount(radio.rxPackets)}  ↑ ${formatCount(radio.txPackets)}`}</span>],
                ['Signal (RSSI)', <span className="num">{radio.lastRssi !== null ? `${radio.lastRssi} dBm` : '–'}</span>],
                ['Noise floor', <span className="num">{radio.noiseDbm !== null ? `${radio.noiseDbm} dBm` : '–'}</span>],
                ['Frames not decoded', <span className="num">{radio.rxFrames > 0 ? `${((radio.rxDecodeErrors / radio.rxFrames) * 100).toFixed(1)} %` : '–'}</span>],
                ['Airtime', <span className="num">{`↓ ${radio.airtime.rxPct.toFixed(1)} %  ↑ ${radio.airtime.txPct.toFixed(1)} %`}</span>],
              ]}
            />
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/** Copies text, with a fallback for browsers that refuse the clipboard API (plain HTTP). */
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('The browser did not allow copying.');
}

function SystemData() {
  const report = useSystemReport();
  const [copied, setCopied] = useState<'copied' | string | null>(null);
  async function onCopy() {
    setCopied(null);
    try {
      const text = await report.mutateAsync();
      await copyText(text);
      setCopied('copied');
    } catch (error) {
      setCopied(errorMessage(error));
    }
  }
  return (
    <>
      <div className={styles.action}>
        <div>
          <p className={styles.serviceName}>System data</p>
          <p className={styles.unit}>Versions of the hub, web UI, installer, plugins and OS, for a support request. No passwords or keys.</p>
        </div>
        <Button busy={report.isPending} onClick={() => void onCopy()}>
          Copy system data
        </Button>
      </div>
      {copied === 'copied' ? <Notice>Copied. Paste it into your message.</Notice> : null}
      {copied && copied !== 'copied' ? <Notice tone="danger">{copied}</Notice> : null}
      <Logs />
      <TelemetryRow />
    </>
  );
}

function TelemetryRow() {
  const telemetry = useTelemetry();
  const set = useSetTelemetry();
  const download = useDownloadTelemetry();
  const device = useDevice();
  const state = telemetry.data;
  const recording = state?.state === 'recording';
  async function onDownload() {
    const blob = await download.mutateAsync();
    saveFile(blob, `kaonic-telemetry-${device.data?.codename ?? 'device'}-${fileStamp(Date.now())}.ktl`);
  }
  const summary = !state
    ? null
    : recording
      ? `Recording for ${formatDuration(state.elapsedSecs)}: ${formatBytes(state.bytes)}, ${state.records} records. Stops by itself after ${Math.round(state.maxSecs / 60)} min.`
      : state.state === 'stopped'
        ? `Recorded ${formatBytes(state.bytes)}, ${state.records} records${state.reason && state.reason !== 'stopped' ? ` (ended: ${state.reason})` : ''}. Kept until the next recording or a restart.`
        : null;
  return (
    <>
      <div className={styles.action}>
        <div>
          <p className={styles.serviceName}>Telemetry</p>
          <p className={styles.unit}>
            Records every radio frame and packet, push-to-talk and the state of this device into one file for analysis. Held in memory: gone after a restart.
          </p>
        </div>
        <div className={styles.buttons}>
          <Button variant={recording ? 'danger' : 'default'} busy={set.isPending} disabled={!state} onClick={() => set.mutate(!recording)}>
            {recording ? 'Stop' : 'Start'}
          </Button>
          <Button
            iconOnly
            aria-label="Download the recording"
            title="Download the recording"
            busy={download.isPending}
            disabled={!state || state.state === 'idle'}
            onClick={() => void onDownload().catch(() => undefined)}
          >
            <Download aria-hidden />
          </Button>
        </div>
      </div>
      {summary ? <Notice tone={recording ? 'warn' : 'neutral'}>{summary}</Notice> : null}
      {set.isError || download.isError ? <Notice tone="danger">{errorMessage(set.error ?? download.error)}</Notice> : null}
    </>
  );
}

/** The device's event log: the newest lines in a popup, or everything as a file. */
function Logs() {
  const log = useEventLog();
  const download = useDownloadLogs();
  const device = useDevice();
  const [open, setOpen] = useState(false);
  async function onDownload() {
    const blob = await download.mutateAsync();
    saveFile(blob, `kaonic-logs-${device.data?.codename ?? 'device'}-${fileStamp(Date.now())}.txt`);
  }
  return (
    <>
      <div className={styles.action}>
        <div>
          <p className={styles.serviceName}>Logs</p>
          <p className={styles.unit}>Group key sync, provisioning and secure links, kept on the device. The download adds the system data and the hub's latest log.</p>
        </div>
        <div className={styles.buttons}>
          <Button busy={log.isPending} onClick={() => { setOpen(true); log.mutate(); }}>
            See logs
          </Button>
          <Button iconOnly aria-label="Download logs" title="Download logs" busy={download.isPending} onClick={() => void onDownload().catch(() => undefined)}>
            <Download aria-hidden />
          </Button>
        </div>
      </div>
      {download.isError ? <Notice tone="danger">{errorMessage(download.error)}</Notice> : null}
      {open ? (
        <Dialog title="Latest 100 log lines" wide onClose={() => setOpen(false)}>
          {log.isError ? (
            <Notice tone="danger">{errorMessage(log.error)}</Notice>
          ) : log.data ? (
            log.data.length === 0 ? <p>Nothing logged yet.</p> : <pre className={styles.log}>{[...log.data].reverse().join('\n')}</pre>
          ) : (
            <Skeleton lines={6} />
          )}
        </Dialog>
      ) : null}
    </>
  );
}

function MaintenancePanel({ admin }: { admin: boolean }) {
  const reboot = useReboot();
  const reset = useFactoryReset();
  const [confirming, setConfirming] = useState(false);
  const needsPassword = useAuthState().data?.passwordSet ?? true;
  const [password, setPassword] = useState('');

  function onReset(event: FormEvent) {
    event.preventDefault();
    reset.mutate(password);
  }

  return (
    <Panel title="Maintenance">
      <div className={styles.maintenance}>
        {admin ? <SystemData /> : null}
        <div className={styles.action}>
          <div>
            <p className={styles.serviceName}>Restart the device</p>
            <p className={styles.unit}>Connections drop for about a minute.</p>
          </div>
          <Button busy={reboot.isPending} onClick={() => reboot.mutate()}>Restart device</Button>
        </div>
        {reboot.isSuccess ? <Notice>The device is restarting. This page reconnects when it is back.</Notice> : null}
        {reboot.isError ? <Notice tone="danger">{errorMessage(reboot.error)}</Notice> : null}

        <div className={styles.action}>
          <div>
            <p className={styles.serviceName}>Factory reset</p>
            <p className={styles.unit}>Erases the password, keys, certificates and all settings. The device gets a new identity and starts from setup again.</p>
          </div>
          {!confirming ? <Button variant="danger" onClick={() => setConfirming(true)}>Factory reset</Button> : null}
        </div>
        {confirming ? (
          <form className={styles.confirm} onSubmit={onReset}>
            {needsPassword ? (
              <Field label="Enter the password to confirm" error={reset.isError ? errorMessage(reset.error) : undefined}>
                {(control) => (
                  <Input {...control} type="password" autoComplete="current-password" autoFocus required value={password} onChange={(event) => setPassword(event.target.value)} />
                )}
              </Field>
            ) : reset.isError ? (
              <Notice tone="danger">{errorMessage(reset.error)}</Notice>
            ) : null}
            <div className={styles.confirmActions}>
              <Button type="submit" variant="danger" busy={reset.isPending}>Erase everything</Button>
              <Button onClick={() => { setConfirming(false); setPassword(''); reset.reset(); }}>Cancel</Button>
            </div>
          </form>
        ) : null}
      </div>
    </Panel>
  );
}
