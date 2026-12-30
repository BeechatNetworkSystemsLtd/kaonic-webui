import { useEffect, useState, type FormEvent } from 'react';
import { validationFields, type RadioBand, type SwitchNode, type SwitchNodes } from '@/api';
import { ShieldUser } from 'lucide-react';
import { useAdaptation, useAuthState, useCancelRadioSwitch, useDevice, usePeers, useRadioBands, useSetRadioBandFilter, useUpdateRadioBand, useUpdateRadioBandEverywhere } from '@/data/queries';
import { formatFrequency } from '@/lib/format';
import { DEFAULT_TRAFFIC_RANGE, TRAFFIC_RANGES, TrafficChart } from '@/features/traffic/TrafficChart';
import { Page } from '@/shell/Page';
import { Badge, Button, Dialog, Field, FormError, LoadError, Notice, Panel, Segmented, Select, Skeleton } from '@/ui';
import { BAND_NAMES } from './bands';
import { boardRangeHint, filterNote, outsideBoardRange } from './filters';
import { useBandFrames } from './frameHistory';
import { centreHz, RadioConfigFields, useRadioDraft } from './RadioConfigFields';
import { MeshRadioPanel, RadioTestDialog, RunningTestNotice } from './RadioTest';
import { Waterfall } from './Waterfall';
import styles from './RadioPage.module.css';

export default function RadioPage() {
  const radio = useRadioBands();
  const auth = useAuthState();
  const [windowMs, setWindowMs] = useState<number>(DEFAULT_TRAFFIC_RANGE);

  return (
    <Page
      title="Radio"
      description="Each of the two radios has a sub-GHz and a 2.4 GHz band. Devices talk to each other only on a band where frequency and modulation match."
      actions={<Segmented label="Traffic time range" options={TRAFFIC_RANGES} value={windowMs} onChange={setWindowMs} />}
    >
      {radio.isPending ? (
        <Skeleton lines={5} />
      ) : radio.isError ? (
        <LoadError error={radio.error} onRetry={() => void radio.refetch()} />
      ) : (
        <>
          <MeshRadioPanel bands={radio.data} isAdmin={auth.data?.role === 'admin'} />
          {radio.data.map((band) => (
            <BandPanel key={band.id} band={band} windowMs={windowMs} isAdmin={auth.data?.role === 'admin'} />
          ))}
        </>
      )}
    </Page>
  );
}

/** One band: its settings on the left, what it is doing on the air on the right. */
function BandPanel({ band, windowMs, isAdmin }: { band: RadioBand; windowMs: number; isAdmin: boolean }) {
  const on = band.config.modulation.kind !== 'off';
  // The change on every node this panel follows.
  const [progress, setProgress] = useState<{ changeId: string | null } | null>(null);
  return (
    <Panel
      title={BAND_NAMES[band.id]}
      actions={
        <>
          {band.interface ? <Badge>{band.state === 'emulated' ? `${band.interface}, emulated` : band.interface}</Badge> : null}
          {!on ? <Badge>Off</Badge> : band.usedBy.length ? <Badge tone="accent">Used by {band.usedBy.join(', ')}</Badge> : <Badge>Not in use</Badge>}
        </>
      }
    >
      {band.pendingSwitch ? <PendingSwitchNotice band={band} onDetails={() => setProgress({ changeId: band.pendingSwitch?.changeId ?? null })} /> : null}
      {progress ? <SwitchProgressDialog band={band} changeId={progress.changeId} onClose={() => setProgress(null)} /> : null}
      {band.test?.running ? <RunningTestNotice band={band} canStop={isAdmin} /> : null}
      <div className={styles.band}>
        {/* The key resets the form to the saved values whenever they change. */}
        <BandForm key={JSON.stringify(band.config)} band={band} onStarted={(changeId) => setProgress({ changeId })} />
        {on ? <BandActivity band={band} windowMs={windowMs} /> : <p className={styles.off}>This band is switched off. Choose a modulation to turn it on.</p>}
      </div>
    </Panel>
  );
}

function BandActivity({ band, windowMs }: { band: RadioBand; windowMs: number }) {
  const frames = useBandFrames(band.id);
  return (
    <div className={styles.activity}>
      <TrafficChart channel={band.id} name="Traffic" windowMs={windowMs} height={110} />
      <div className={styles.frames}>
        <h3 className={styles.subtitle}>Frames on the air, last minute</h3>
        <Waterfall label={`${BAND_NAMES[band.id]} frames by frequency and time`} frames={frames} centerHz={band.config.frequencyHz} />
      </div>
    </div>
  );
}

/** Ticks once a second, for countdowns. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** A moment as UTC time of day. */
const utc = (ms: number) => `${new Date(ms).toISOString().slice(11, 19)} UTC`;

const target = (config: RadioBand['config']) => `${formatFrequency(centreHz(config))}, ${config.modulation.kind.toUpperCase()}`;

/** A change of this band waiting to happen or to be confirmed. */
function PendingSwitchNotice({ band, onDetails }: { band: RadioBand; onDetails?: () => void }) {
  const pending = band.pendingSwitch!;
  const now = useNow();
  const seconds = Math.max(0, Math.ceil((pending.at - now) / 1000));
  const everyNode = Boolean(pending.changeId);
  const text = pending.switched
    ? everyNode
      ? `Switched to ${target(pending.config)}. Waiting for the admin's confirmation; without it this node goes back.`
      : `Switched to ${target(pending.config)}. Waiting to hear another node; if none is heard within a minute, this node goes back.`
    : pending.stage === 'preparing'
      ? `Checking a change to ${target(pending.config)} with every node.`
      : `${everyNode ? 'Every node switches' : 'Switches'} to ${target(pending.config)} in ${seconds} s (${utc(pending.at)}).`;
  return (
    <Notice tone="warn">
      {text}{' '}
      {onDetails && pending.nodes ? (
        <Button type="button" size="small" onClick={onDetails}>
          Progress
        </Button>
      ) : null}
    </Notice>
  );
}

const STEPS = ['Check', 'Switch', 'Confirm'] as const;

type NodeState = { label: string; tone: 'neutral' | 'ok' | 'warn' | 'danger' };

/** Each node once, with where it stands. */
function nodeRows(nodes: SwitchNodes, stage: string): { node: SwitchNode; state: NodeState }[] {
  const rows = new Map<string, { node: SwitchNode; state: NodeState }>();
  const ended = stage === 'kept' || stage === 'reverted';
  const calledOff = stage === 'cancelling' || stage === 'cancelled';
  const set = (list: SwitchNode[], state: NodeState) => list.forEach((node) => rows.set(node.id, { node, state }));
  set(nodes.missing, stage === 'preparing' ? { label: 'Checking', tone: 'neutral' } : { label: 'No answer', tone: 'danger' });
  set(
    nodes.accepted,
    calledOff
      ? { label: 'Called off', tone: 'neutral' }
      : stage === 'confirming'
        ? { label: 'Confirming', tone: 'neutral' }
        : ended
          ? { label: 'Not confirmed', tone: 'warn' }
          : { label: 'Ready', tone: 'ok' },
  );
  set(nodes.olderHubs, { label: 'Older hub', tone: 'warn' });
  set(nodes.unreached, { label: 'No link', tone: 'danger' });
  set(nodes.refused, { label: 'Refused', tone: 'danger' });
  if (!calledOff) set(nodes.confirmed, { label: 'Confirmed', tone: 'ok' });
  return [...rows.values()].sort((a, b) => (a.node.codename ?? a.node.id).localeCompare(b.node.codename ?? b.node.id));
}

/** The hub's summary without its change id, as a sentence. */
const outcomeText = (summary: string) => {
  const text = summary.replace(/^change [0-9a-f]+ /, '');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
};

/** The admin's change of the mesh band on every node, step by step and node by node. */
function SwitchProgressDialog({ band, changeId, onClose }: { band: RadioBand; changeId: string | null; onClose: () => void }) {
  const cancel = useCancelRadioSwitch();
  const bands = useRadioBands();
  const now = useNow();
  const pending = band.pendingSwitch?.changeId && (!changeId || band.pendingSwitch.changeId === changeId) ? band.pendingSwitch : null;
  const last = !pending && band.lastSwitch && (!changeId || band.lastSwitch.changeId === changeId) ? band.lastSwitch : null;
  // Until the hub shows the change, keep asking (the page polls only while a change is pending).
  const known = Boolean(pending || last);
  const { refetch } = bands;
  useEffect(() => {
    if (known) return;
    const timer = setInterval(() => void refetch(), 1000);
    return () => clearInterval(timer);
  }, [known, refetch]);
  const stage = pending?.stage ?? last?.outcome ?? null;
  const nodes = pending?.nodes ?? last?.nodes;
  const config = pending?.config ?? last?.config;
  const step = stage === 'preparing' ? 0 : stage === 'scheduled' ? 1 : 2;
  const seconds = pending ? Math.max(0, Math.ceil((pending.at - now) / 1000)) : 0;
  const status = last
    ? outcomeText(last.summary)
    : stage === 'preparing'
      ? `Checking with ${nodes?.targets ?? 0} node${nodes?.targets === 1 ? '' : 's'}…`
      : stage === 'scheduled'
        ? `Switching in ${seconds} s (${utc(pending!.at)}).`
        : stage === 'confirming'
          ? 'Switched. Waiting for the nodes to confirm…'
          : stage === 'cancelling'
            ? pending?.switched
              ? 'Calling it off: telling every node to go back…'
              : 'Calling it off: telling every node…'
            : 'Waiting for the hub…';
  const done = Boolean(last);
  const kept = last?.outcome === 'kept';
  return (
    <Dialog title={config ? `Mesh band to ${target(config)}` : 'Mesh band change'} onClose={onClose}>
      <ol className={styles.steps}>
        {STEPS.map((name, index) => (
          <li key={name} data-state={done ? (kept ? 'done' : 'off') : index < step ? 'done' : index === step ? 'now' : 'next'}>
            {name}
          </li>
        ))}
      </ol>
      <p className={styles.switchStatus} data-outcome={done ? last?.outcome : undefined} aria-live="polite">
        {status}
      </p>
      {nodes && nodes.targets > 0 ? (
        <ul className={styles.switchNodes}>
          {nodeRows(nodes, stage ?? 'preparing').map(({ node, state }) => (
            <li key={node.id}>
              <span title={node.id}>{node.codename || node.id.slice(0, 8)}</span>
              <Badge tone={state.tone}>{state.label}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <FormError error={cancel.error} />
      <div className={styles.actions}>
        {pending && stage !== 'cancelling' ? (
          <Button type="button" variant="danger" busy={cancel.isPending} onClick={() => cancel.mutate(band.id)}>
            Call off
          </Button>
        ) : null}
        <Button type="button" variant={done ? 'primary' : 'default'} onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}

function BandForm({ band, onStarted }: { band: RadioBand; onStarted: (changeId: string | null) => void }) {
  // What adaptation runs on this band now, while it adapts.
  const adaptation = useAdaptation();
  const adapted = adaptation.data?.bands.find((adapting) => adapting.band === band.id && adapting.enabled);
  const running = adapted ? adapted.now : undefined;
  const draft = useRadioDraft(band.config, band);
  const update = useUpdateRadioBand();
  const everywhere = useUpdateRadioBandEverywhere();
  const auth = useAuthState();
  const [confirming, setConfirming] = useState(false);
  const [testing, setTesting] = useState(false);
  const fieldErrors = { ...validationFields(update.error), ...validationFields(everywhere.error) };
  const off = draft.config.modulation.kind === 'off';
  const mesh = band.usedBy.includes('mesh');
  const isAdmin = auth.data?.role === 'admin';
  // Only the Kaonic Admin device can change the mesh band of every node.
  const adminDevice = useDevice().data?.isAdmin ?? false;
  const peers = usePeers();
  // Our nodes without a secure link now: a change on every node does not reach them.
  const unreachable = adminDevice ? (peers.data ?? []).filter((peer) => peer.list === 'whitelist' && !peer.trust.isAdmin && (!peer.online || peer.link.state !== 'active')) : [];
  const startEverywhere = (now: boolean) => {
    setConfirming(false);
    everywhere.mutate({ id: band.id, config: draft.config, now }, { onSuccess: (result) => onStarted(result.changeId) });
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (draft.valid) update.mutate({ id: band.id, config: draft.config });
  }

  return (
    <>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <RadioConfigFields draft={draft} errors={fieldErrors} capabilities={band.capabilities ?? []} running={running} />
        <BandFrontEnd band={band} centre={centreHz(draft.config)} canChange={isAdmin} />

        {mesh && draft.dirty ? (
          <Notice tone="warn">
            The mesh runs on this band. Changing it on this node only cuts it off from nodes that keep the old setting; use "Apply to all nodes" from the
            Kaonic Admin device.
          </Notice>
        ) : null}

        <FormError error={update.error ?? everywhere.error} />

        <div className={styles.actions}>
          <span className={styles.rssi}>{off ? '' : band.lastRssi !== null ? `Last signal ${band.lastRssi} dBm` : 'No signal received yet'}</span>
          {isAdmin && band.config.modulation.kind !== 'off' && band.state !== 'emulated' ? (
            <Button type="button" onClick={() => setTesting(true)} title="Send a raw test frame with this band's saved settings">
              Test message
            </Button>
          ) : null}
        </div>
        <div className={styles.applyRow}>
          {mesh && isAdmin && adminDevice ? (
            <Button
              type="button"
              variant="danger"
              busy={everywhere.isPending}
              disabled={!draft.dirty || !draft.valid || off || Boolean(band.pendingSwitch)}
              onClick={() => setConfirming(true)}
              title="Kaonic Admin only: changes the mesh band on every node"
            >
              <ShieldUser aria-hidden />
              Apply to all nodes
            </Button>
          ) : null}
          <Button type="submit" variant="primary" busy={update.isPending} disabled={!draft.dirty || !draft.valid}>
            {mesh ? 'Apply to this node' : 'Apply'}
          </Button>
        </div>

        {confirming ? (
          <Dialog title="Change the mesh band on every node?" onClose={() => setConfirming(false)}>
            <p>
              Every node with a link to this device first checks {target(draft.config)}; then all switch together and keep it once this device confirms. A
              node that is not confirmed goes back to the old setting.
            </p>
            {unreachable.length > 0 ? (
              <Notice tone="warn">
                {unreachable.length === 1 ? '1 node is' : `${unreachable.length} nodes are`} out of reach and will stay on the old radio settings:{' '}
                {unreachable.map((peer) => peer.codename || peer.id.slice(0, 8)).join(', ')}. They cannot reach the mesh until their radio is changed by hand.
              </Notice>
            ) : null}
            <div className={styles.actions}>
              <Button type="button" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => startEverywhere(false)}>
                Switch
              </Button>
              <Button type="button" variant="primary" onClick={() => startEverywhere(true)}>
                Switch now
              </Button>
            </div>
          </Dialog>
        ) : null}
      </form>
      {/* Outside the form: its own submit must not also submit the band's settings. */}
      {testing ? <RadioTestDialog band={band} onClose={() => setTesting(false)} /> : null}
    </>
  );
}

/** The board's range for the band and its sub-GHz filter. Informative: nothing here limits the settings. */
function BandFrontEnd({ band, centre, canChange }: { band: RadioBand; centre: number; canChange: boolean }) {
  const setFilter = useSetRadioBandFilter();
  const range = boardRangeHint(band);
  const outside = outsideBoardRange(band, centre);
  const filters = band.filters ?? [];
  const active = filters.find((filter) => filter.index === band.activeFilter);
  return (
    <>
      {range ? <p className={styles.hint}>{outside ? `${range}. Outside this board's range.` : range}</p> : null}
      {band.filterState === 'unavailable' ? (
        <p className={styles.hint}>Filter control unavailable</p>
      ) : band.filterState === 'ok' && filters.length > 0 ? (
        <Field label="Filter" hint={filterNote(band, centre) ?? undefined} error={setFilter.error?.message}>
          {(field) => (
            <Select
              {...field}
              value={String(band.filter ?? 'auto')}
              disabled={!canChange || setFilter.isPending}
              onChange={(event) => setFilter.mutate({ id: band.id, filter: event.target.value === 'auto' ? 'auto' : Number(event.target.value) })}
            >
              <option value="auto">{active ? `Auto (${active.label})` : 'Auto'}</option>
              {filters.map((filter) => (
                <option key={filter.index} value={String(filter.index)}>
                  {filter.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
    </>
  );
}
