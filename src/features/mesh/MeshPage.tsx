import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Volume2, X } from 'lucide-react';
import type { NodeList, Peer } from '@/api';
import { errorMessage } from '@/api';
import { nodePagePath } from '@/app/pages';
import { useAdaptation, useDevice, useNetwork, usePeers, usePtt, useRadioBands, useRadioStats, useSetNodeList } from '@/data/queries';
import { useNodeName } from '@/data/nodeLabel';
import { LINK_TEXT, LIST_TEXT } from '@/features/nodes/labels';
import { BAND_NAMES } from '@/features/radio/bands';
import { NodeShield } from '@/features/nodes/NodeShield';
import { seenText } from '@/lib/format';
import { Button, KeyValues, LoadError, Notice, Skeleton, Status } from '@/ui';
import { MeshGraph, MeshLegend } from './MeshGraph';
import { SELF } from './meshLayout';
import styles from './MeshPage.module.css';

type Act = (id: string, list: NodeList) => void;

/** A device in range that announces it waits for an admin, and nobody has decided about yet. */
const waitsToJoin = (peer: Peer) => peer.online && peer.list === 'none' && peer.trust.network === 'unprovisioned' && peer.trust.provisioning === null;

/**
 * The mesh radio's noise floor and TX power, in the map's corner. With adaptation on, the
 * values it runs (and its steadier noise floor); otherwise the configured power and the last
 * energy reading.
 */
function MeshRadio() {
  const bands = useRadioBands();
  const stats = useRadioStats();
  const adaptation = useAdaptation();
  const mesh = bands.data?.find((band) => band.usedBy.includes('mesh'));
  if (!mesh) return null;
  const adapting = adaptation.data?.bands.find((band) => band.band === mesh.id && band.enabled);
  const noise = adapting?.noiseFloorDbm ?? stats.data?.find((band) => band.band === mesh.id)?.noiseDbm ?? null;
  const power = adapting?.now.txPower ?? mesh.config.txPower;
  const adapted = adapting !== undefined && adapting.now.txPower !== adapting.configured.txPower;
  return (
    <dl className={styles.radio} aria-label={`${BAND_NAMES[mesh.id]}: noise floor and TX power`}>
      <div>
        <dt>Noise floor</dt>
        <dd className="num">{noise === null ? '–' : `${noise} dBm`}</dd>
      </div>
      <div>
        <dt>TX power</dt>
        <dd className="num">
          {power}
          {adapted ? <span className={styles.radioOf}> of {adapting.configured.txPower}, adapted</span> : null}
        </dd>
      </div>
    </dl>
  );
}

/**
 * The home page: the mesh as a 3D map that fills the whole middle column. The
 * page itself never scrolls; the wheel zooms the map. Everything about a device
 * is in the popup that opens when you select it.
 */
export default function MeshPage() {
  const nodeName = useNodeName();
  const peers = usePeers();
  const ptt = usePtt();
  const device = useDevice();
  const sharing = useNetwork().data?.sharing;
  const move = useSetNodeList();
  const [selected, setSelected] = useState<string | null>(null);
  const act: Act = (id, list) => move.mutate({ id, list });

  useEffect(() => {
    document.title = 'Mesh · Kaonic';
  }, []);

  if (peers.isPending) return <div className={styles.message}><Skeleton lines={4} /></div>;
  if (peers.isError) return <div className={styles.message}><LoadError error={peers.error} onRetry={() => void peers.refetch()} /></div>;

  const selectedPeer = peers.data.find((peer) => peer.id === selected) ?? null;
  // A selected device that has left the list simply closes its popup.
  const selectedId = selected === SELF ? SELF : (selectedPeer?.id ?? null);
  const inRange = peers.data.filter((peer) => peer.online).length;
  const whitelisted = peers.data.filter((peer) => peer.list === 'whitelist').length;
  const waiting = peers.data.filter(waitsToJoin);
  // Where internet goes: this node as the exit node, else the one it uses. A node with internet
  // of its own uses none: it is shown the one the network lists first.
  const exitNode = sharing?.role === 'exit' ? SELF : (sharing?.exitId ?? (sharing?.role === 'own' ? (sharing.exits[0] ?? null) : null));
  const close = () => setSelected(null);
  const talker = ptt.data?.floor.state !== 'idle' ? (ptt.data?.floor.talker ?? null) : null;
  const speaking = talker ? (talker.local ? SELF : talker.id) : null;

  return (
    <div className={styles.stage}>
      <MeshGraph
        peers={peers.data}
        selfIdentity={device.data?.identityHash ?? null}
        selfIsAdmin={device.data?.isAdmin ?? false}
        selected={selectedId}
        speaking={speaking}
        exit={exitNode}
        onSelect={setSelected}
        popup={
          selectedId === SELF ? (
            <SelfDetails onClose={close} />
          ) : selectedPeer ? (
            <PeerDetails
              peer={selectedPeer}
              peers={peers.data}
              busy={move.isPending && move.variables.id === selectedPeer.id}
              error={move.isError && move.variables.id === selectedPeer.id ? move.error : null}
              act={act}
              onClose={close}
            />
          ) : null
        }
      />

      <MeshRadio />

      {/* Text and buttons laid over the map. Only the buttons take clicks; the rest lets drags through. */}
      <header className={styles.heading}>
        <h1 className={styles.title}>Mesh</h1>
        <p className={`${styles.count} num`}>
          {inRange === 1 ? '1 node in range' : `${inRange} nodes in range`}, {whitelisted} whitelisted
        </p>
        {talker ? (
          <p className={styles.speaking} aria-live="polite">
            <Volume2 aria-hidden />
            <span>{talker.local ? 'This device' : talker.codename || nodeName(talker.id)}</span>
            {talker.isAdmin ? <span className={styles.speakingAdmin}>admin</span> : null}
          </p>
        ) : null}
        {waiting.map((peer) => (
          <button key={peer.id} type="button" className={styles.asking} onClick={() => setSelected(peer.id)}>
            <span className="mono">{nodeName(peer.id)}</span> waits to join
          </button>
        ))}
      </header>
      <div className={styles.legend}>
        <MeshLegend />
      </div>
    </div>
  );
}

/* ── popups ── */

function PopupFrame({ title, icon, subtitle, onClose, children }: { title: string; icon?: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <div className={styles.popup}>
      <div className={styles.popupHead}>
        <div>
          <p className={`${styles.popupTitle} mono`}>
            {title}
            {icon}
          </p>
          {subtitle ? <p className={styles.popupSub}>{subtitle}</p> : null}
        </div>
        <Button variant="ghost" size="small" iconOnly aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      {children}
    </div>
  );
}

interface PeerDetailsProps {
  peer: Peer;
  peers: readonly Peer[];
  busy: boolean;
  error: unknown;
  act: Act;
  onClose: () => void;
}

function PeerDetails({ peer, peers, busy, error, act, onClose }: PeerDetailsProps) {
  const nodeName = useNodeName();
  const via = peers.find((candidate) => candidate.id === peer.viaId);
  const dash = '–';
  return (
    <PopupFrame title={nodeName(peer.id)} icon={<NodeShield peer={peer} text />} subtitle={peer.tag || undefined} onClose={onClose}>
      <Status tone={peer.online ? 'ok' : 'neutral'}>{peer.online ? 'In range' : seenText(peer.lastSeenTs, 'Out of range, last seen')}</Status>
      <KeyValues
        rows={[
          ['Codename', <span className="mono">{peer.codename}</span>],
          ['List', LIST_TEXT[peer.list]],
          ['Link', peer.link.detail && peer.link.state !== 'active' ? `${LINK_TEXT[peer.link.state]}: ${peer.link.detail}` : LINK_TEXT[peer.link.state]],
          ['Signal (RSSI)', <span className="num">{peer.rssi !== null ? `${peer.rssi} dBm` : dash}</span>],
          ['Hops', <span className="num">{peer.hops ?? dash}</span>],
          ['Reached through', peer.hops === 1 ? 'direct' : <span className="mono">{via ? nodeName(via.id) : dash}</span>],
          ['Round trip', <span className="num">{peer.rttMs !== null ? `${peer.rttMs} ms` : dash}</span>],
          ['IP address', <span className="mono">{peer.tunnelIp ?? dash}</span>],
          ['Identity', <span className={`${styles.hash} mono`}>{peer.id}</span>],
        ]}
      />
      {peer.trust.provisioning?.state === 'running' ? (
        <Notice>Setting this device up: {peer.trust.provisioning.detail}.</Notice>
      ) : peer.trust.provisioning?.state === 'failed' ? (
        <Notice tone="danger">Could not set this device up: {peer.trust.provisioning.detail}.</Notice>
      ) : null}
      {error ? <Notice tone="danger">{errorMessage(error)}</Notice> : null}
      <div className={styles.popupActions}>
        <PeerActions peer={peer} busy={busy} act={act} />
        <Link className={styles.popupLink} to={nodePagePath(peer.id)}>Open node page</Link>
      </div>
    </PopupFrame>
  );
}

/**
 * What can be done from the popup. Whitelisting a device that waits to join
 * sets it up (provisions it), which needs it in range; a device that belongs
 * to another admin cannot be whitelisted at all. Removing a node is left to
 * its node page and the node table, away from a click on the map.
 */
function PeerActions({ peer, busy, act }: { peer: Peer; busy: boolean; act: Act }) {
  if (peer.trust.isAdmin || peer.list === 'whitelist') return null;
  if (peer.list === 'blacklist') return <Button size="small" busy={busy} onClick={() => act(peer.id, 'none')}>Take off the blacklist</Button>;
  const provisioning = peer.trust.provisioning?.state === 'running';
  const needsSetup = peer.trust.network !== 'ours';
  return (
    <Button
      size="small"
      variant="primary"
      busy={busy || provisioning}
      disabled={peer.trust.network === 'other' || (needsSetup && !peer.online)}
      onClick={() => act(peer.id, 'whitelist')}
    >
      {needsSetup ? 'Set up and whitelist' : 'Add to whitelist'}
    </Button>
  );
}

function SelfDetails({ onClose }: { onClose: () => void }) {
  const nodeName = useNodeName();
  const device = useDevice().data;
  const network = useNetwork().data;
  if (!device) return <PopupFrame title="This device" onClose={onClose}><Skeleton /></PopupFrame>;
  return (
    <PopupFrame title={nodeName(device.identityHash)} subtitle="This device" onClose={onClose}>
      <KeyValues
        rows={[
          ['Codename', <span className="mono">{device.codename}</span>],
          ['Model', device.model],
          ['Serial', <span className="mono">{device.serial}</span>],
          ['Hostname', <span className="mono">{device.hostname}.local</span>],
          ['IP address', <span className="mono">{network?.lan.address ?? '–'}</span>],
          ['Identity', <span className={`${styles.hash} mono`}>{device.identityHash}</span>],
        ]}
      />
    </PopupFrame>
  );
}
