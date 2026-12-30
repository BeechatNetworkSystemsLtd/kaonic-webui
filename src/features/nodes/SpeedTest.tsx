import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Gauge } from 'lucide-react';
import { api, type Peer, type SpeedTestInput, type SpeedTestJob, type SpeedTestPhase, type SpeedTestResult } from '@/api';
import { useNodeName } from '@/data/nodeLabel';
import { Button, Dialog, Field, Notice, Segmented, Select } from '@/ui';
import { SpeedChart, SpeedGauge } from './SpeedGauge';
import { announcement, current, DEFAULT_INPUT, DIRECTION_COLORS, DIRECTION_NAMES, DIRECTIONS, DURATIONS, formatSpeed, MODES, radioText, secondsLeft, speedParts, stageOf, startErrorText, summaryOf, type Stage } from './speedTestView';
import styles from './SpeedTest.module.css';

const POLL_MS = 1000;

/**
 * The speed test popup for one node: choose, start, watch it run, read the result. The
 * node opens a server for this one test; traffic goes at the lowest priority the radio has.
 */
export function SpeedTestDialog({ peer, onClose }: { peer: Peer; onClose: () => void }) {
  const nodeName = useNodeName();
  const [input, setInput] = useState<SpeedTestInput>(DEFAULT_INPUT);
  const [jobId, setJobId] = useState<string | null>(null);
  const start = useMutation({ mutationFn: (choice: SpeedTestInput) => api.speedTest.start(peer.id, choice), onSuccess: (job) => setJobId(job.id) });
  const job = useQuery({
    queryKey: ['speedTestJob', jobId],
    queryFn: () => api.speedTest.job(jobId!),
    enabled: jobId !== null,
    refetchInterval: (query) => (query.state.data?.state === 'running' ? POLL_MS : false),
  });
  const cancel = useMutation({ mutationFn: (id: string) => api.speedTest.cancel(id) });
  const shown = jobId === null ? null : (job.data ?? start.data ?? null);
  const stage = stageOf(start.isPending, shown);

  // Closed while running: nobody would see it, so it stops.
  const close = () => {
    if (jobId !== null && stage.kind === 'running') void api.speedTest.cancel(jobId).catch(() => undefined);
    onClose();
  };

  const again = () => {
    setJobId(null);
    start.reset();
    cancel.reset();
  };

  return (
    <Dialog title={`Speed test with ${peer.codename || nodeName(peer.id)}`} icon={<Gauge />} onClose={close}>
      <SpeedTestBody
        stage={stage}
        input={input}
        onInput={setInput}
        startError={start.error}
        cancelling={cancel.isPending}
        onStart={() => start.mutate(input)}
        onCancel={() => jobId && cancel.mutate(jobId)}
        onAgain={again}
        onClose={close}
      />
    </Dialog>
  );
}

interface BodyProps {
  stage: Stage;
  input: SpeedTestInput;
  onInput: (input: SpeedTestInput) => void;
  startError: unknown;
  cancelling: boolean;
  onStart: () => void;
  onCancel: () => void;
  onAgain: () => void;
  onClose: () => void;
}

/** The popup's content in each stage; stateless. */
export function SpeedTestBody(props: BodyProps) {
  const { stage } = props;
  const result = stage.kind === 'result' || stage.kind === 'stopped' ? stage.job.result : null;
  const said = stage.kind === 'result' || stage.kind === 'stopped' ? `Speed test ended. ${result && result.phases.length ? announcement(result) : 'Nothing was measured.'}` : '';
  return (
    <>
      {/* Stays in place across the stages, so screen readers hear the numbers when they come. */}
      <p className="visually-hidden" role="status">
        {said}
      </p>
      <StageView {...props} />
    </>
  );
}

function StageView({ stage, input, onInput, startError, cancelling, onStart, onCancel, onAgain, onClose }: BodyProps) {
  if (stage.kind === 'form' || stage.kind === 'starting') {
    const mode = MODES.find((candidate) => candidate.value === input.mode) ?? MODES[0]!;
    const starting = stage.kind === 'starting';
    const submit = (event: FormEvent) => {
      event.preventDefault();
      if (!starting) onStart();
    };
    return (
      <form className={styles.form} onSubmit={submit}>
        <div className={styles.go}>
          <button type="submit" className={styles.goButton} aria-busy={starting || undefined} aria-label={starting ? 'Asking the node' : 'Start the speed test'}>
            <span className={styles.goRing} aria-hidden />
            <span aria-hidden>{starting ? '…' : 'GO'}</span>
          </button>
          <span className={styles.caption} aria-live="polite">
            {starting ? 'Asking the node…' : 'Start'}
          </span>
        </div>
        <Field label="Type" hint={mode.hint}>
          {(control) => (
            <Select {...control} value={input.mode} onChange={(event) => onInput({ ...input, mode: event.target.value as SpeedTestInput['mode'] })}>
              {MODES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className={styles.choices}>
          <div className={styles.choice}>
            <span className={styles.label}>Direction</span>
            <Segmented label="Direction" options={DIRECTIONS} value={input.direction} onChange={(direction) => onInput({ ...input, direction })} />
          </div>
          <div className={styles.choice}>
            <span className={styles.label}>Duration{input.direction === 'both' ? ', each way' : ''}</span>
            <Segmented label="Duration" options={DURATIONS} value={input.durationS} onChange={(durationS) => onInput({ ...input, durationS })} />
          </div>
        </div>
        {startError ? <Notice tone="danger">{startErrorText(startError)}</Notice> : null}
        <p className={styles.note}>It uses the radio for the whole test, and stops by itself if someone talks.</p>
      </form>
    );
  }

  if (stage.kind === 'running') return <Running job={stage.job} input={input} cancelling={cancelling} onCancel={onCancel} />;

  const { job } = stage;
  const result = job.result;
  const measured = result !== null && result.phases.length > 0;
  return (
    <div className={styles.form}>
      {stage.kind === 'stopped' ? <Notice tone={job.state === 'cancelled' ? 'neutral' : 'warn'}>{job.error?.message || result?.stoppedText || 'The test stopped.'}</Notice> : null}
      {measured ? <Result result={result} /> : <p className="muted">Nothing was measured.</p>}
      <div className={styles.buttons}>
        <Button variant="primary" onClick={onAgain}>
          Run again
        </Button>
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

const ARROWS = { download: ArrowDown, upload: ArrowUp };

/** The directions of this test, the running one marked, the finished ones with their speed. */
function Directions({ job, input }: { job: SpeedTestJob; input: SpeedTestInput }) {
  const directions: Array<SpeedTestPhase['direction']> = input.direction === 'both' ? ['download', 'upload'] : [input.direction];
  const phases = job.result?.phases ?? [];
  const running = phases.at(-1)?.direction ?? directions[0];
  return (
    <div className={styles.directions}>
      {directions.map((direction) => {
        const Arrow = ARROWS[direction];
        const phase = phases.find((candidate) => candidate.direction === direction);
        const done = phase !== undefined && direction !== running;
        return (
          <span key={direction} className={styles.direction} data-active={direction === running || undefined}>
            <Arrow style={{ color: DIRECTION_COLORS[direction] }} aria-hidden />
            {DIRECTION_NAMES[direction]}
            {done ? <span className="num">{formatSpeed(phase.steadyKbps)}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

function Running({ job, input, cancelling, onCancel }: { job: SpeedTestJob; input: SpeedTestInput; cancelling: boolean; onCancel: () => void }) {
  const { phase, kbps } = current(job);
  const left = secondsLeft(job, input);
  const direction = phase?.direction ?? (input.direction === 'upload' ? 'upload' : 'download');
  const color = DIRECTION_COLORS[direction];
  return (
    <div className={styles.form}>
      <Directions job={job} input={input} />
      <SpeedGauge kbps={kbps} color={color} caption={phase ? DIRECTION_NAMES[phase.direction] : 'Starting'} />
      <SpeedChart samples={phase?.samplesKbps ?? []} color={color} />
      <p className={styles.note}>
        {job.detail || 'Starting'}
        {left > 0 ? `, ${left} s left` : ''}
      </p>
      <div className={styles.track} role="progressbar" aria-label="Speed test" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(job.progress * 100)}>
        <span style={{ width: `${Math.round(job.progress * 100)}%`, background: color }} />
      </div>
      <div className={styles.buttons}>
        <Button variant="danger" busy={cancelling} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The finished test: each direction's steady speed big, then the link's figures in a row. */
function Result({ result }: { result: SpeedTestResult }) {
  const summary = summaryOf(result);
  const figures: Array<[string, string]> = [];
  if (summary.idleRttMs !== null) figures.push(['Ping', `${summary.idleRttMs} ms`]);
  if (summary.loadedRttMs !== null) figures.push(['Loaded', `${summary.loadedRttMs} ms`]);
  if (summary.jitterMs !== null) figures.push(['Jitter', `${summary.jitterMs} ms`]);
  if (summary.lossPct !== null) figures.push(['Loss', `${summary.lossPct} %`]);
  const radio = radioText(result.radio);
  const phases = [summary.download, summary.upload].filter((phase): phase is SpeedTestPhase => phase !== null);
  return (
    <>
      <div className={styles.headlines}>
        {phases.map((phase) => (
          <Headline key={phase.direction} phase={phase} />
        ))}
      </div>
      {figures.length ? (
        <dl className={styles.row}>
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className="num">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {radio ? <p className={styles.note}>{radio}</p> : null}
      <details className={styles.details}>
        <summary>Details</summary>
        {phases.map((phase) => (
          <PhaseDetails key={phase.direction} phase={phase} />
        ))}
      </details>
    </>
  );
}

function Headline({ phase }: { phase: SpeedTestPhase }) {
  const Arrow = ARROWS[phase.direction];
  const steady = speedParts(phase.steadyKbps);
  const color = DIRECTION_COLORS[phase.direction];
  return (
    <section className={styles.headline} aria-label={DIRECTION_NAMES[phase.direction]}>
      <span className={styles.label}>
        <Arrow style={{ color }} aria-hidden />
        {DIRECTION_NAMES[phase.direction]}
      </span>
      <span className={styles.reading}>
        <span className={`${styles.huge} num`}>{steady.value}</span>
        <span className={styles.unit}>{steady.unit}</span>
      </span>
      <span className={styles.caption}>Max sustained</span>
      <SpeedChart samples={phase.samplesKbps} color={color} label={`${DIRECTION_NAMES[phase.direction]}, second by second`} />
    </section>
  );
}

function PhaseDetails({ phase }: { phase: SpeedTestPhase }) {
  const rows: Array<[string, string]> = [
    ['Average', formatSpeed(phase.avgKbps)],
    ['Peak', formatSpeed(phase.peakKbps)],
  ];
  if (phase.lossPct !== null) rows.push(['Lost', `${phase.lossPct} %`]);
  if (phase.jitterMs !== null) rows.push(['Jitter', `${phase.jitterMs} ms`]);
  if (phase.retransmits !== null) rows.push(['Resent', `${phase.retransmits} segments`]);
  if (phase.rttMs !== null) rows.push(['Round trip', `${Math.round(phase.rttMs)} ms${phase.rttMaxMs !== null ? `, at most ${Math.round(phase.rttMaxMs)} ms` : ''}`]);
  if (phase.rateKbps !== null) rows.push(['Sent at', formatSpeed(phase.rateKbps)]);
  rows.push(['Moved', `${Math.round(phase.bytes / 1000)} kB in ${phase.durationS} s`]);
  return (
    <section aria-label={DIRECTION_NAMES[phase.direction]}>
      <h3 className={styles.detailsTitle}>{DIRECTION_NAMES[phase.direction]}</h3>
      <dl className={styles.figures}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
