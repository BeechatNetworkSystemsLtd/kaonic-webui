import { useState } from 'react';
import type { AdaptationEntry, AdaptationHistory } from '@/api';
import { useAdaptation, useAdaptationHistory, useDevice } from '@/data/queries';
import { BAND_NAMES } from '@/features/radio/bands';
import { fileStamp, saveFile } from '@/lib/download';
import { formatClock } from '@/lib/format';
import { Badge, Button, EmptyState, LoadError, Panel, Segmented, Skeleton } from '@/ui';
import { LineChart } from '@/ui/LineChart';
import { TRAFFIC_RANGES } from './TrafficChart';
import styles from './TrafficPage.module.css';

const dbm = (value: number) => `${Math.round(value)} dBm`;
const db = (value: number) => `${Math.round(value)} dB`;

/** What adaptation ran over time on one band: the threshold against the noise, the power, the margin. */
function AdaptationCharts({ history }: { history: AdaptationHistory }) {
  const [windowMs, setWindowMs] = useState<number>(TRAFFIC_RANGES[1].value);
  const last = <T,>(values: T[]) => values.at(-1);
  const threshold = last(history.ccaThresholdDbm);
  const noise = last(history.noiseFloorDbm);
  const power = last(history.txPower);
  const margin = last(history.marginDb);
  return (
    <section className={styles.adaptCharts} aria-label={`${BAND_NAMES[history.band]}: adapted values`}>
      <div className={styles.adaptChartsHead}>
        <h3 className={styles.adaptChartsTitle}>{BAND_NAMES[history.band]}</h3>
        <Segmented label="Chart time range" options={TRAFFIC_RANGES} value={windowMs} onChange={setWindowMs} />
      </div>
      <div className={styles.adaptChartsGrid}>
        <div>
          <h4 className={styles.adaptChartTitle}>
            Busy threshold and noise floor
            <span className={`${styles.adaptNow} num`}>
              {threshold !== undefined ? dbm(threshold) : '–'}
              {noise !== undefined && noise !== null ? `, noise ${dbm(noise)}` : ''}
            </span>
          </h4>
          <LineChart
            label="Busy threshold and noise floor, dBm"
            times={history.times}
            windowMs={windowMs}
            formatValue={dbm}
            series={[
              { id: 'threshold', label: 'Busy threshold', color: 'var(--series-adapt-a)', values: history.ccaThresholdDbm, step: true },
              { id: 'noise', label: 'Noise floor', color: 'var(--series-adapt-b)', values: history.noiseFloorDbm },
            ]}
            references={[{ label: 'Configured threshold', value: history.configuredCcaThresholdDbm }]}
          />
        </div>
        <div>
          <h4 className={styles.adaptChartTitle}>
            TX power
            <span className={`${styles.adaptNow} num`}>
              now {power ?? '–'} of {history.configuredTxPower}
            </span>
          </h4>
          <LineChart
            label="TX power, register value"
            times={history.times}
            windowMs={windowMs}
            formatValue={(value) => String(Math.round(value))}
            series={[{ id: 'power', label: 'TX power', color: 'var(--series-adapt-a)', values: history.txPower, step: true }]}
            references={[{ label: 'Configured, the most it uses', value: history.configuredTxPower }]}
          />
        </div>
        <div>
          <h4 className={styles.adaptChartTitle}>
            Weakest neighbour’s margin
            <span className={`${styles.adaptNow} num`}>{margin !== undefined && margin !== null ? db(margin) : 'waiting for reports'}</span>
          </h4>
          <LineChart
            label="Weakest neighbour's margin, dB"
            times={history.times}
            windowMs={windowMs}
            formatValue={db}
            series={[{ id: 'margin', label: 'Margin', color: 'var(--series-adapt-b)', values: history.marginDb }]}
            references={[
              { label: 'Step down above', value: history.downMarginDb },
              { label: 'Step up below', value: history.upMarginDb },
            ]}
          />
        </div>
      </div>
    </section>
  );
}

type Filter = 'all' | 'changes' | 'rollbacks';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'changes', label: 'Changes' },
  { value: 'rollbacks', label: 'Rollbacks' },
];

const PART_NAMES: Record<AdaptationEntry['part'], string> = { adaptation: 'Adaptation', cca: 'Busy threshold', power: 'TX power', bypass: 'LNA bypass' };

const shown = (entry: AdaptationEntry, filter: Filter) =>
  filter === 'all' || (filter === 'changes' ? entry.outcome === 'changed' : entry.reason === 'rollback');

/** The last decisions of every band's adaptation, newest first, with what each was based on. */
export function AdaptationPanel() {
  const adaptation = useAdaptation();
  const adapting = adaptation.data?.bands.some((band) => band.enabled) ?? false;
  const history = useAdaptationHistory(adapting);
  const device = useDevice();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<number | null>(null);

  if (adaptation.isPending) return <Skeleton lines={3} />;
  if (adaptation.isError) return <LoadError error={adaptation.error} onRetry={() => void adaptation.refetch()} />;
  const { bands, entries, kept } = adaptation.data;
  const on = bands.filter((band) => band.enabled);
  const rows = entries.filter((entry) => shown(entry, filter)).reverse();

  const save = () =>
    saveFile(
      new Blob([JSON.stringify(adaptation.data, null, 2)], { type: 'application/json' }),
      `kaonic-adaptation-${device.data?.codename ?? 'device'}-${fileStamp(Date.now())}.json`,
    );

  return (
    <Panel
      title="Adaptation"
      actions={
        <div className={styles.inline}>
          {on.map((band) => (
            <Badge key={band.band} tone="accent">
              {BAND_NAMES[band.band]}: power {band.now.txPower}/{band.configured.txPower}, busy {band.now.ccaThresholdDbm} dBm{band.noiseFloorDbm !== null ? `, noise ${band.noiseFloorDbm} dBm` : ''}
            </Badge>
          ))}
          <Segmented label="Show" options={FILTERS} value={filter} onChange={setFilter} />
          <Button type="button" size="small" onClick={save} disabled={entries.length === 0}>
            Save
          </Button>
        </div>
      }
    >
      {adapting ? history.data?.map((band) => <AdaptationCharts key={band.band} history={band} />) : null}
      {entries.length === 0 ? (
        <EmptyState title={on.length ? 'No decisions yet' : 'Adaptation is off'}>
          {on.length
            ? 'Decisions appear here as the band adapts.'
            : 'Turn it on for a band on the Radio page, under the band’s advanced settings.'}{' '}
          The last {kept} are kept until the hub restarts.
        </EmptyState>
      ) : (
        <ol className={styles.adaptLog}>
          {rows.map((entry) => (
            <li key={entry.seq} data-outcome={entry.outcome} data-rollback={entry.reason === 'rollback' || undefined}>
              <button type="button" className={styles.adaptRow} aria-expanded={open === entry.seq} onClick={() => setOpen(open === entry.seq ? null : entry.seq)}>
                <span className="num">{formatClock(entry.tsMs)}</span>
                <span>{PART_NAMES[entry.part]}</span>
                <span>{entry.text}</span>
                {entry.outcome === 'held' ? <Badge>held</Badge> : null}
              </button>
              {open === entry.seq ? (
                <dl className={styles.adaptInputs}>
                  <dt>Band</dt>
                  <dd>{BAND_NAMES[entry.band]} ({entry.interface})</dd>
                  <dt>Reason</dt>
                  <dd>{entry.reason}</dd>
                  {entry.part === 'power' ? (
                    <>
                      <dt>Neighbours</dt>
                      <dd className="num">
                        {entry.inputs.neighbours} heard directly{entry.peer ? `; decided by ${entry.peer}` : ''}
                        {entry.inputs.marginDb !== null ? `, ${entry.inputs.marginDb} dB margin` : ''}
                      </dd>
                    </>
                  ) : null}
                  <dt>Noise floor</dt>
                  <dd className="num">{entry.inputs.noiseFloorDbm ?? '–'} dBm from {entry.inputs.readings} readings, last {entry.inputs.lastEdDbm ?? '–'} dBm</dd>
                  <dt>Frames dropped</dt>
                  <dd className="num">{entry.inputs.droppedPct ?? '–'} %, {entry.inputs.heardFrames ?? '–'} heard</dd>
                  <dt>Extra margin, cap</dt>
                  <dd className="num">+{entry.inputs.boostDb} dB, {entry.inputs.capDbm ?? '–'} dBm</dd>
                </dl>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
