import { useState, type FormEvent } from 'react';
import { validationFields, type BandId, type RadioBand, type RadioTest, type RadioTestFormat, type RadioTestRequest } from '@/api';
import { TEST_MAX_BYTES, testPayload, testProblems } from '@/api/radioLimits';
import { useRadioTest, useSetMeshRadio, useStartRadioTest, useStopRadioTest } from '@/data/queries';
import { Badge, Button, Dialog, Field, FormError, Input, Notice, Panel, Segmented, Select, Textarea } from '@/ui';
import { BAND_IDS, BAND_NAMES } from './bands';
import styles from './RadioPage.module.css';

/*
 * Test messages (raw frames on a band, below the mesh) and the choice of the band that
 * carries the mesh.
 */

type Mode = 'once' | 'repeat';

const FORMATS = [
  { value: 'text' as const, label: 'Text' },
  { value: 'hex' as const, label: 'Hex' },
];
const MODES = [
  { value: 'once' as const, label: 'Once' },
  { value: 'repeat' as const, label: 'Repeat' },
];

/** "every 1 s", "every 250 ms". */
export function describeInterval(ms: number): string {
  return ms % 1000 === 0 ? `every ${ms / 1000} s` : `every ${ms} ms`;
}

/** What a run did so far, in a sentence. */
export function describeTest(test: RadioTest): string {
  const sent = `${test.sent} sent${test.failed ? `, ${test.failed} failed` : ''}`;
  if (test.intervalMs === null) return test.failed ? 'The message was not sent.' : 'The message was sent.';
  const plan = `${test.bytes} bytes ${describeInterval(test.intervalMs)}${test.count !== null ? `, ${test.count} times` : ''}`;
  return test.running ? `Sending ${plan}: ${sent}.` : `Stopped: ${sent} (${plan}).`;
}

/** A running test on a band, with its Stop button, shown above the band's settings. */
export function RunningTestNotice({ band, canStop }: { band: RadioBand; canStop: boolean }) {
  const test = useRadioTest(band.id, true);
  const stop = useStopRadioTest();
  const current = test.data ?? band.test;
  if (!current?.running) return null;
  return (
    <Notice tone="warn">
      <div className={styles.testRow}>
        <span>Test message: {describeTest(current)}</span>
        {canStop ? (
          <Button type="button" size="small" busy={stop.isPending} onClick={() => stop.mutate(band.id)}>
            Stop
          </Button>
        ) : null}
      </div>
    </Notice>
  );
}

/** Compose and send a test message on one band: once, or repeatedly until stopped. */
export function RadioTestDialog({ band, onClose }: { band: RadioBand; onClose: () => void }) {
  const [message, setMessage] = useState('Kaonic test message');
  const [format, setFormat] = useState<RadioTestFormat>('text');
  const [mode, setMode] = useState<Mode>('once');
  const [intervalMs, setIntervalMs] = useState('1000');
  const [count, setCount] = useState('');
  const start = useStartRadioTest();
  const stop = useStopRadioTest();
  const test = useRadioTest(band.id, true);
  const current = test.data ?? band.test ?? null;
  const running = Boolean(current?.running);
  const mesh = band.usedBy.includes('mesh');

  const request: RadioTestRequest = {
    message,
    format,
    ...(mode === 'repeat' ? { intervalMs: Number(intervalMs) } : {}),
    ...(mode === 'repeat' && count.trim() !== '' ? { count: Number(count) } : {}),
  };
  const problems = testProblems(request);
  const errors = { ...problems, ...validationFields(start.error) };
  const payload = testPayload(message, format);
  const bytes = 'bytes' in payload ? payload.bytes.length : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // React bubbles submit through the component tree: never into a form around this dialog.
    event.stopPropagation();
    if (Object.keys(problems).length === 0) start.mutate({ id: band.id, request });
  }

  return (
    <Dialog title={`Test message on ${BAND_NAMES[band.id]}`} onClose={onClose}>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <p className={styles.hint}>
          The message goes out as one raw radio frame with this band's settings, for a receiver or spectrum analyser to pick up. Other Kaonic devices do not
          show it.
        </p>
        {mesh ? <Notice>The mesh runs on this band: test messages share the air with it, so keep the interval long while the mesh is in use.</Notice> : null}

        <Segmented label="Message format" options={FORMATS} value={format} onChange={setFormat} />
        <Field
          label="Message"
          hint={bytes !== null ? `${bytes} of ${TEST_MAX_BYTES} bytes` : format === 'hex' ? 'Hex bytes, such as 4b 41 4f 4e 49 43.' : undefined}
          error={errors.message}
        >
          {(control) => <Textarea {...control} rows={5} spellCheck={false} value={message} onChange={(event) => setMessage(event.target.value)} />}
        </Field>

        <Segmented label="How often" options={MODES} value={mode} onChange={setMode} />
        {mode === 'repeat' ? (
          <div className={styles.pair}>
            <Field label="Interval, ms" error={errors.intervalMs}>
              {(control) => <Input {...control} className="num" type="number" min={100} step={100} value={intervalMs} onChange={(event) => setIntervalMs(event.target.value)} />}
            </Field>
            <Field label="Count" hint="Empty: until stopped." error={errors.count}>
              {(control) => <Input {...control} className="num" type="number" min={1} value={count} onChange={(event) => setCount(event.target.value)} />}
            </Field>
          </div>
        ) : null}

        <FormError error={start.error && Object.keys(validationFields(start.error)).length === 0 ? start.error : null} />
        <FormError error={stop.error} />
        {current ? (
          <p className={styles.testStatus} role="status">
            {running ? <Badge tone="accent">Sending</Badge> : null} {describeTest(current)}
            {current.lastError ? ` Last error: ${current.lastError}.` : ''}
          </p>
        ) : null}

        <div className={styles.actions}>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
          <span className={styles.actionGroup}>
            {running ? (
              <Button type="button" variant="danger" busy={stop.isPending} onClick={() => stop.mutate(band.id)}>
                Stop
              </Button>
            ) : null}
            <Button type="submit" variant="primary" busy={start.isPending} disabled={Object.keys(problems).length > 0}>
              {mode === 'once' ? 'Send' : running ? 'Restart' : 'Start'}
            </Button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}

/** Which band carries the mesh, and moving it to another one. */
export function MeshRadioPanel({ bands, isAdmin }: { bands: RadioBand[]; isAdmin: boolean }) {
  const setMeshRadio = useSetMeshRadio();
  const [asking, setAsking] = useState<BandId | null>(null);
  const mesh = bands.find((band) => band.usedBy.includes('mesh'));
  // No mesh (a laptop) or the emulator's single radio: nothing to choose.
  if (!mesh || mesh.state === 'emulated') return null;
  const target = asking === null ? null : (bands.find((band) => band.id === asking) ?? null);
  const sameRange = target !== null && target.range === mesh.range;

  return (
    <Panel title="Mesh radio" actions={<Badge tone="accent">{`${BAND_NAMES[mesh.id]}${mesh.interface ? `, ${mesh.interface}` : ''}`}</Badge>}>
      <div className={styles.meshRadio}>
        <p className={styles.hint}>
          The mesh, and the VPN and push-to-talk on it, run on one radio and band. Move them if this radio has no antenna or is damaged, or to change band.
        </p>
        <Field label="Radio and band for the mesh">
          {(control) => (
            <Select
              {...control}
              className={styles.meshSelect}
              value={mesh.id}
              disabled={!isAdmin || setMeshRadio.isPending}
              onChange={(event) => {
                const id = event.target.value as BandId;
                if (id !== mesh.id) setAsking(id);
              }}
            >
              {BAND_IDS.filter((id) => bands.some((band) => band.id === id)).map((id) => (
                <option key={id} value={id}>
                  {BAND_NAMES[id]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <FormError error={setMeshRadio.error} />
      {setMeshRadio.data?.restarting ? <Notice>The hub is restarting on {setMeshRadio.data.interface}. This page reconnects when it is back.</Notice> : null}

      {asking !== null && target ? (
        <Dialog title={`Move the mesh to ${BAND_NAMES[asking]}?`} onClose={() => setAsking(null)}>
          {sameRange ? (
            <p>
              The mesh band's settings ({mesh.interface}: frequency, modulation, power and filter) are copied to {BAND_NAMES[target.id]}, and the hub restarts
              on it. The mesh, VPN and push-to-talk stop for about half a minute.
            </p>
          ) : (
            <>
              <p>
                {BAND_NAMES[target.id]} runs on its own settings, and the hub restarts on it. The mesh, VPN and push-to-talk stop for about half a minute.
              </p>
              <Notice tone="warn">
                Only this node moves. It loses its link to every node still on {BAND_NAMES[mesh.id]} until you move them to {BAND_NAMES[target.id]} too, and this
                page goes with it if you reach this node over the mesh.
              </Notice>
            </>
          )}
          <p>Fit an antenna to that radio's {target.range === 'sub_ghz' ? 'sub-GHz' : '2.4 GHz'} connector first. The other nodes are not changed.</p>
          <div className={styles.actions}>
            <Button type="button" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              busy={setMeshRadio.isPending}
              onClick={() => {
                const id = asking;
                setAsking(null);
                setMeshRadio.mutate(id);
              }}
            >
              Move and restart
            </Button>
          </div>
        </Dialog>
      ) : null}
    </Panel>
  );
}
