import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import type { NetworkState, WifiConfig } from '@/api';
import { SETUP_ADDRESS } from '@/api/clientLan';
import { useAuthState, useDevice, useNetwork, useNetworkSharing, useNetworkToggle, usePeers, useWifi, type NetworkToggle } from '@/data/queries';
import { Page } from '@/shell/Page';
import { Button, Dialog, KeyValues, LoadError, Notice, Skeleton, Status, Switch } from '@/ui';
import { KaonicMark } from '@/ui/KaonicMark';
import { copyText } from '@/lib/clipboard';
import { useNodeName } from '@/data/nodeLabel';
import { consumerCards, DIALOG_BUTTON, exitCodename, exitName, internetStatus, sourceCards, type Card, type CardDialog, type CardMesh, type InternetStatus } from './cards';
import { isUsbUpstream, riskyChange, sharingLine, toggleError, USB_UNSAVED } from './changes';
import { CONSUMER_LABELS, HUB_HELP, SOURCE_LABELS, USB_UPSTREAM } from './labels';
import { meshName } from './meshMap';
import { ExitDialog } from './ExitDialog';
import { HotspotDialog } from './HotspotDialog';
import { LanForm } from './LanForm';
import { WifiNetworksDialog } from './WifiNetworksDialog';
import { consumerWire, hubView, popupControls, sourceWire, tileView, usbAddress, wifiJoined, type HubView, type TileView } from './tiles';
import { layoutOf, layoutWires, type Box, type Wire } from './wires';
import styles from './NetworkPage.module.css';

/** How long the page keeps reading the network after a change, while a port still settles. */
const SETTLE_MS = 30_000;
/** After switching USB to tethering: the page keeps reading while the port settles. */
const USB_SETTLE_MS = 90_000;

export default function NetworkPage() {
  const nodeName = useNodeName();
  const [poll, setPoll] = useState({ until: 0, always: false });
  const network = useNetwork(poll.until, poll.always);
  const toggle = useNetworkToggle();
  const device = useDevice().data;
  const selfId = device ? nodeName(device.identityHash) : null;
  const sessionAdmin = useAuthState().data?.role === 'admin';
  const [pending, setPending] = useState<NetworkToggle | null>(null);
  const exits = network.data?.sharing?.exits ?? [];
  const risk = pending ? riskyChange(pending, selfId, exits) : null;
  const usbSwitching = toggle.isPending && isUsbUpstream(toggle.variables);
  const setupAddress = network.data?.lan.setupAddress ?? SETUP_ADDRESS;

  function send(change: NetworkToggle) {
    setPending(null);
    // The answer may never come back if the page runs over USB: keep reading from the start.
    if (isUsbUpstream(change)) setPoll({ until: Date.now() + USB_SETTLE_MS, always: true });
    toggle.mutate(change, { onSuccess: () => !isUsbUpstream(change) && setPoll({ until: Date.now() + SETTLE_MS, always: false }) });
  }

  // Shown on the page and again in an open popup, which covers the page.
  const notices = (
    <>
      {toggle.isError ? <Notice tone="danger">{toggleError(toggle.error, toggle.variables, setupAddress)}</Notice> : null}
      {usbSwitching ? (
        <Notice tone="warn">
          Switching the USB port to USB tethering. Over USB this page may disconnect; over Wi-Fi or LAN it stays reachable at{' '}
          <span className="mono">{setupAddress}</span>. {USB_UNSAVED}
        </Notice>
      ) : null}
    </>
  );

  return (
    <Page title="Network" description="Where internet comes from and who gets it. Select a tile for its details and settings.">
      {notices}
      {network.data && !sessionAdmin ? <Notice>Signed in as a viewer: sign in as admin to change these settings.</Notice> : null}
      {/* A failed read keeps the last picture: the USB switch can cut the page off for a while. */}
      {network.isPending ? (
        <Skeleton lines={5} />
      ) : !network.data ? (
        <LoadError error={network.error} onRetry={() => void network.refetch()} />
      ) : (
        <FlowGraph
          network={network.data}
          identityHash={device?.identityHash ?? null}
          canChange={sessionAdmin}
          busy={toggle.isPending}
          notices={notices}
          onPopup={() => toggle.isError && toggle.reset()}
          onToggle={(change) => (riskyChange(change, selfId, exits) ? setPending(change) : send(change))}
        />
      )}
      {pending && risk ? (
        <Dialog title={risk.title} onClose={() => setPending(null)}>
          <p>{risk.text}</p>
          <div className={styles.confirmActions}>
            <Button variant="primary" onClick={() => send(pending)}>
              {risk.confirm}
            </Button>
            <Button onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </Dialog>
      ) : null}
    </Page>
  );
}

interface Measured {
  sources: Wire[];
  consumers: Wire[];
}

/** Why the mesh cannot reach the clients on a custom client network. */
const LAN_CONFLICT: Record<NonNullable<NetworkState['lan']['conflict']>, string> = {
  peer: 'Another node uses an overlapping network',
  local: 'Overlaps another network of this device',
};

/** What is open over the graph: a tile's popup, the centre's, or a card's own settings. */
type Open = { tile: string } | 'hub' | CardDialog | null;

interface FlowGraphProps {
  network: NetworkState;
  identityHash: string | null;
  /** The session may change the settings (an admin). */
  canChange: boolean;
  busy: boolean;
  notices: ReactNode;
  /** A tile's popup opens. */
  onPopup: () => void;
  onToggle: (change: NetworkToggle) => void;
}

/**
 * The network as a wiring diagram: sources feed this device, this device feeds
 * the consumers. Tiles are ordinary buttons that open a popup; the wires are an
 * SVG laid over the same box and redrawn whenever a tile moves or changes size.
 * The stylesheet picks the layout; the wires follow where the tiles ended up.
 */
function FlowGraph({ network, identityHash, canChange, busy, notices, onPopup, onToggle }: FlowGraphProps) {
  const nodeName = useNodeName();
  const root = useRef<HTMLDivElement>(null);
  const hub = useRef<HTMLButtonElement>(null);
  const sourceRefs = useRef(new Map<string, HTMLElement>());
  const consumerRefs = useRef(new Map<string, HTMLElement>());
  const [measured, setMeasured] = useState<Measured | null>(null);
  const internet = internetStatus(network);
  const online = internet.health === 'working';
  const exit = exitName(network.sharing, nodeName);
  const sources = sourceCards(network, exit);
  const consumers = consumerCards(network);
  // The single Wi-Fi radio is a client (STA), an access point (AP), or both at once.
  const wifi = useWifi().data;
  const [open, setOpen] = useState<Open>(null);
  const context = { wifi, exit, online, unchecked: internet.health === 'unchecked' };
  const centre = hubView(network, internet, identityHash, exit, nodeName);

  function toggle(card: Card, enabled: boolean) {
    const change = card.toggle(enabled);
    if (!change) return;
    onToggle(change);
    // Client mode is no use without a network to join: go straight to choosing one.
    if (card.id === 'wifi_client' && enabled && wifi?.saved.length === 0) setOpen('networks');
  }

  const sourceIds = sources.map((card) => card.id).join();
  const consumerIds = consumers.map((card) => card.id).join();

  useEffect(() => {
    const container = root.current;
    if (!container) return;

    const measure = () => {
      const frame = container.getBoundingClientRect();
      const boxOf = (element: HTMLElement | null | undefined): Box | null => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { left: rect.left - frame.left, top: rect.top - frame.top, width: rect.width, height: rect.height };
      };
      const hubBox = boxOf(hub.current);
      const sourceBoxes = (sourceIds ? sourceIds.split(',') : []).map((id) => boxOf(sourceRefs.current.get(id)));
      const consumerBoxes = (consumerIds ? consumerIds.split(',') : []).map((id) => boxOf(consumerRefs.current.get(id)));
      if (!hubBox || sourceBoxes.includes(null) || consumerBoxes.includes(null)) return;

      const boxes = [...sourceBoxes, ...consumerBoxes] as Box[];
      setMeasured(layoutWires(layoutOf(hubBox, boxes), sourceBoxes as Box[], hubBox, consumerBoxes as Box[]));
    };

    // Any tile changing size or place can move every wire.
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    container.querySelectorAll('[data-card]').forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [sourceIds, consumerIds]);

  const wires = measured
    ? [
        ...sources.map((card, index) => ({ id: card.id, wire: measured.sources[index], state: sourceWire(card) })),
        ...consumers.map((card, index) => ({ id: card.id, wire: measured.consumers[index], state: consumerWire(card, online) })),
      ]
    : [];

  // The open tile is found again on every read, so its popup follows the live state.
  const openId = typeof open === 'object' && open ? open.tile : null;
  const openSide = sources.some((card) => card.id === openId) ? 'source' : 'consumer';
  const openCard = openId ? [...sources, ...consumers].find((card) => card.id === openId) : undefined;
  const close = () => setOpen(null);
  const openTile = (tile: string) => {
    onPopup();
    setOpen({ tile });
  };

  return (
    <div ref={root} className={styles.graph}>
      {measured ? (
        <svg className={styles.wires} aria-hidden>
          {wires.map(({ id, wire, state }) =>
            wire ? (
              <g key={id} className={styles.wire} data-state={state}>
                <path className={styles.line} d={wire.path} />
                {state === 'flow' ? <path className={styles.dots} d={wire.path} /> : null}
                <circle className={styles.port} cx={wire.from.x} cy={wire.from.y} r={4} />
                <circle className={styles.port} cx={wire.to.x} cy={wire.to.y} r={4} />
              </g>
            ) : null,
          )}
        </svg>
      ) : null}

      <section className={styles.column} data-side="source" aria-labelledby="sources-title">
        <h2 id="sources-title" className={styles.columnTitle}>Internet comes from</h2>
        {sources.map((card) => (
          <Tile
            key={card.id}
            view={tileView(card, 'source', context)}
            register={(element) => (element ? sourceRefs.current.set(card.id, element) : sourceRefs.current.delete(card.id))}
            onOpen={() => openTile(card.id)}
          />
        ))}
      </section>

      <button
        ref={hub}
        type="button"
        className={styles.hub}
        data-card
        data-state={centre.state}
        aria-haspopup="dialog"
        aria-label={`${HUB_HELP.title}${centre.id ? ` ${centre.id}` : ''}: network ${centre.subnet}, ${centre.line}`}
        onClick={() => setOpen('hub')}
      >
        <span className={styles.hubMark}>
          <KaonicMark />
        </span>
        <span className={styles.hubText}>
          <span className={styles.hubTitle}>{HUB_HELP.title}</span>
          {centre.id ? <span className={`${styles.hubDetail} mono`}>{centre.id}</span> : null}
          <span className={`${styles.hubDetail} mono`}>{centre.subnet}</span>
          <span className={styles.hubLine}>{centre.line}</span>
        </span>
      </button>

      <section className={styles.column} data-side="consumer" aria-labelledby="consumers-title">
        <h2 id="consumers-title" className={styles.columnTitle}>Who gets connected</h2>
        {consumers.map((card) => (
          <Tile
            key={card.id}
            view={tileView(card, 'consumer', context)}
            register={(element) => (element ? consumerRefs.current.set(card.id, element) : consumerRefs.current.delete(card.id))}
            onOpen={() => openTile(card.id)}
          />
        ))}
      </section>

      <ul className={styles.legend}>
        <li><span className={styles.key} data-state="flow" />Internet flowing</li>
        <li><span className={styles.key} data-state="linked" />Connected, idle</li>
        <li><span className={styles.key} data-state="broken" />Not working</li>
        <li><span className={styles.key} data-state="off" />Off</li>
      </ul>

      {openCard ? (
        <TilePopup
          card={openCard}
          view={tileView(openCard, openSide, context)}
          network={network}
          wifi={wifi}
          exit={exit}
          canChange={canChange}
          busy={busy}
          notices={notices}
          onToggle={onToggle}
          onSwitch={(enabled) => toggle(openCard, enabled)}
          onOpen={setOpen}
          onClose={close}
        />
      ) : null}
      {open === 'hub' ? <HubPopup network={network} internet={internet} centre={centre} exit={exit} canChange={canChange} onClose={close} /> : null}
      {open === 'networks' ? <WifiNetworksDialog canChange={canChange} onClose={close} /> : null}
      {open === 'hotspot' ? <HotspotDialog canChange={canChange} onClose={close} /> : null}
      {open === 'exit' ? <ExitDialog onClose={close} /> : null}
    </div>
  );
}

/** The Wi-Fi icon drawn as signal strength: the dot and three arcs, lit up to `bars` (0 to 4). Null: unknown, all drawn dim. */
function WifiSignal({ bars }: { bars: number | null }) {
  const lit = (step: number) => (bars !== null && bars >= step ? undefined : styles.unlit);
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path className={lit(1)} d="M12 20h.01" />
      <path className={lit(2)} d="M8.5 16.43a5 5 0 0 1 7 0" />
      <path className={lit(3)} d="M5 12.86a10 10 0 0 1 14 0" />
      <path className={lit(4)} d="M2 8.82a15 15 0 0 1 20 0" />
    </svg>
  );
}

function TileIcon({ view }: { view: TileView }) {
  const Icon = view.icon;
  return view.bars !== undefined ? <WifiSignal bars={view.bars} /> : <Icon className={styles.icon} aria-hidden />;
}

/** A compact box: icon, title and one line. Selecting it opens its popup. */
function Tile({ view, register, onOpen }: { view: TileView; register: (element: HTMLElement | null) => void; onOpen: () => void }) {
  return (
    <button
      ref={register}
      type="button"
      className={styles.tile}
      data-card
      data-state={view.state}
      aria-haspopup="dialog"
      aria-label={`${view.title}: ${view.bottom}${view.word === view.bottom ? '' : `. ${view.word}`}`}
      title={view.bottom}
      onClick={onOpen}
    >
      <TileIcon view={view} />
      <span className={styles.tileText}>
        <span className={styles.tileTitle}>{view.title}</span>
        <span className={styles.tileBottom}>{view.bottom}</span>
      </span>
    </button>
  );
}

interface TilePopupProps {
  card: Card;
  view: TileView;
  network: NetworkState;
  wifi: WifiConfig | undefined;
  exit: string | null;
  canChange: boolean;
  busy: boolean;
  notices: ReactNode;
  onToggle: (change: NetworkToggle) => void;
  onSwitch: (enabled: boolean) => void;
  onOpen: (open: Open) => void;
  onClose: () => void;
}

/** A tile's details: what it is, how it is doing, its switch and its own settings. */
function TilePopup({ card, view, network, wifi, exit, canChange, busy, notices, onToggle, onSwitch, onOpen, onClose }: TilePopupProps) {
  const controls = popupControls(card, canChange, busy);
  const peers = usePeers().data;
  // Hubs without `sharing` have no sharing view to ask for.
  const sharingView = useNetworkSharing(network.sharing !== null && card.id === 'mesh_gateway').data;
  const repeater = network.sources.some((source) => source.id === 'wifi_client' && source.enabled) && network.consumers.some((consumer) => consumer.id === 'hotspot' && consumer.enabled);
  const rows = detailRows(card, wifi, exit, repeater, exitCodename(network.sharing, peers, sharingView));

  return (
    <Dialog title={view.title} icon={<TileIcon view={view} />} onClose={onClose}>
      {notices}
      <p className="muted">{card.label.help}</p>
      <div className={styles.popupStatus}>
        <Status tone={view.tone}>{view.word}</Status>
        {view.reason && view.reason !== view.word ? <p className={styles.popupReason}>{view.reason}</p> : null}
      </div>
      <div className={styles.enable}>
        <span>Enabled</span>
        <Switch label={`${view.title} enabled`} checked={card.enabled} disabled={controls.switchDisabled} onChange={onSwitch} />
      </div>
      {controls.note ? <p className={styles.popupNote}>{controls.note}</p> : null}
      {rows.length > 0 ? <KeyValues rows={rows} /> : null}
      {card.mesh ? <MeshReach mesh={card.mesh} busy={busy} canChange={canChange} onToggle={onToggle} /> : null}
      {controls.action ? (
        <div>
          <Button onClick={() => onOpen(controls.action)}>{DIALOG_BUTTON[controls.action]}</Button>
        </div>
      ) : null}
    </Dialog>
  );
}

/** The type-specific details under a tile's switch. */
function detailRows(card: Card, wifi: WifiConfig | undefined, exit: string | null, repeater: boolean, exitCodename: string | null): Array<[string, ReactNode]> {
  const mono = (text: string) => <span className="mono">{text}</span>;
  switch (card.id) {
    case 'wifi_client': {
      const joined = wifiJoined(wifi);
      const rows: Array<[string, ReactNode]> = [['Mode', repeater ? `Client (STA), repeater with ${CONSUMER_LABELS.hotspot.title}` : 'Client (STA)']];
      if (!card.enabled) return rows;
      rows.unshift(['Network', joined.ssid ?? 'None']);
      if (joined.dbm !== null) rows.push(['Signal', `${joined.dbm} dBm`]);
      if (wifi?.client.address) rows.push(['Address', mono(wifi.client.address)]);
      return rows;
    }
    case USB_UPSTREAM: {
      const address = usbAddress(card.detail);
      return card.enabled ? [['Address', address ? mono(address) : 'None yet']] : [];
    }
    case 'mesh_gateway':
      return card.enabled
        ? [['Exit node in use', exit ? <>{mono(exit)}{exitCodename ? <span className="muted"> ({exitCodename})</span> : null}</> : 'None']]
        : [];
    case 'hotspot':
      return [
        ['Mode', repeater ? `Access point (AP), repeater with ${SOURCE_LABELS.wifi_client.title}` : 'Access point (AP)'],
        ...(card.enabled ? ([['Network name', wifi?.hotspot.ssid ?? card.detail], ['Clients', String(card.clients)]] as Array<[string, ReactNode]>) : []),
      ];
    case 'usb_computer':
      return card.enabled ? [['Clients', String(card.clients)]] : [];
    case 'mesh_peers':
      return card.enabled ? [['Nodes using it', String(card.clients)]] : [];
    default:
      return [];
  }
}

interface HubPopupProps {
  network: NetworkState;
  internet: InternetStatus;
  centre: HubView;
  exit: string | null;
  canChange: boolean;
  onClose: () => void;
}

/** This device: its internet, its part in sharing and the network it serves, which an admin may change here. */
function HubPopup({ network, internet, centre, exit, canChange, onClose }: HubPopupProps) {
  const role = sharingLine(network.sharing, exit);
  const { lan } = network;
  const rows: Array<[string, ReactNode]> = [
    ...(centre.id ? ([['Id', <span className="mono">{centre.id}</span>]] as Array<[string, ReactNode]>) : []),
    ['Network', <span className="mono">{lan.subnet}</span>],
    ['Gateway', <span className="mono">{lan.address}</span>],
    ['Setup address', <span className="mono">{lan.setupAddress}</span>],
  ];
  // Hubs that send no `mode` cannot change the client network.
  const editable = lan.mode !== null;
  return (
    <Dialog title={HUB_HELP.title} icon={<KaonicMark />} onClose={onClose}>
      <p className="muted">{HUB_HELP.help}</p>
      <div className={styles.popupStatus}>
        <Status tone={internet.tone}>{internet.text}</Status>
        {role ? <Status tone={role.tone}>{role.text}</Status> : null}
        {lan.conflict ? <Status tone="warn">{LAN_CONFLICT[lan.conflict]}</Status> : null}
      </div>
      {lan.detail ? <Notice tone="warn">{lan.detail}</Notice> : null}
      <KeyValues rows={rows} />
      {!editable ? null : canChange ? <LanForm lan={lan} onClose={onClose} /> : <p className={styles.popupNote}>Sign in as admin to change the client network.</p>}
    </Dialog>
  );
}

interface MeshReachProps {
  mesh: CardMesh;
  busy: boolean;
  canChange: boolean;
  onToggle: (change: NetworkToggle) => void;
}

/** Where the mesh reaches the network behind an upstream port, and the switch for it. */
function MeshReach({ mesh, busy, canChange, onToggle }: MeshReachProps) {
  const [copied, setCopied] = useState(false);

  async function copy(mapped: string) {
    try {
      await copyText(mapped);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // The address stays on screen to copy by hand.
    }
  }

  return (
    <div className={styles.meshReach}>
      <div className={styles.enable}>
        <span>Reachable from the mesh</span>
        <Switch label="Reachable from the mesh" checked={mesh.enabled} disabled={busy || !canChange} onChange={(enabled) => onToggle(mesh.toggle(enabled))} />
      </div>
      {mesh.mapped ? (
        <p className={styles.meshLine}>
          On the mesh as <span className="mono">{meshName(mesh.mapped)}</span>
          <Button variant="ghost" size="small" iconOnly aria-label={copied ? 'Copied' : `Copy ${mesh.mapped}`} title={copied ? 'Copied' : `Copy ${mesh.mapped}`} onClick={() => void copy(mesh.mapped!)}>
            {copied ? <Check /> : <Copy />}
          </Button>
        </p>
      ) : null}
      <p className={styles.popupNote}>{mesh.detail}</p>
    </div>
  );
}
