import type { ExposeId, NetworkSharing, NetworkSharingView, NetworkState, Peer, PortMesh, PortStatus, SourceId } from '@/api';
import type { NameNode } from '@/data/nodeLabel';
import { shortHash } from '@/lib/format';
import type { NetworkToggle } from '@/data/queries';
import type { Tone } from '@/ui';
import { labelFor, SOURCE_LABELS, USB_UPSTREAM, type PortId, type PortLabel } from './labels';

/*
 * What the Network page draws, worked out from a node's network state: one card
 * per port, what its switch does, and why it may be locked.
 */

export interface Card {
  id: PortId;
  label: PortLabel;
  enabled: boolean;
  status: PortStatus;
  detail: string;
  clients: number;
  /** The switch cannot be used, whatever else is going on. */
  locked: boolean;
  /** A line under the detail: why it is locked, or what turning it on also does. */
  note: string | null;
  /** The hub is too old for the port: it has no settings to open either. */
  unsupported?: boolean;
  /** The change the switch asks for, to on (`true`) or off. Null: it does nothing that way. */
  toggle: (enabled: boolean) => NetworkToggle | null;
  /** How the mesh reaches the port's network, for upstream ports of hubs that map them. */
  mesh: CardMesh | null;
  /** On the upstream the hub's probe checks: whether its internet works. */
  internet?: InternetHealth;
}

export interface CardMesh extends PortMesh {
  /** The change the "reachable from the mesh" switch asks for. */
  toggle: (enabled: boolean) => NetworkToggle;
}

const cardMesh = (id: ExposeId, mesh: PortMesh | undefined): CardMesh | null =>
  mesh ? { ...mesh, toggle: (enabled) => ({ kind: 'expose', id, enabled }) } : null;

export type InternetHealth = 'working' | 'unchecked' | 'sign_in' | 'down' | 'none';

export interface InternetStatus {
  /** The upstream in a few words (`Wi-Fi`, `USB tethering`, `mesh`); null with none. */
  from: string | null;
  health: InternetHealth;
  tone: Tone;
  /** For the node on the Network page. */
  text: string;
  /** For tight places like the status bar. */
  short: string;
}

type Upstream = Exclude<SourceId, 'mesh_gateway'> | typeof USB_UPSTREAM;

/**
 * The upstream the hub's probe checks, and what the probe says. USB tethering while it has an
 * address, else the source the hub names. A hub stops naming Wi-Fi once its internet is not
 * known to work, though the client stays joined: Wi-Fi is then still the one probed.
 * Hubs without the probe (no `sharing`) are taken at their word.
 */
function probed(network: NetworkState): { id: Upstream; health: InternetHealth } | null {
  const { sharing, activeSource } = network;
  const health = !sharing ? 'working' : ({ online: 'working', needs_sign_in: 'sign_in', offline: 'down', unknown: 'unchecked' } as const)[sharing.internet] ?? 'unchecked';
  if (network.usbUpstream?.status === 'active') return { id: USB_UPSTREAM, health };
  if (activeSource && activeSource !== 'mesh_gateway') return { id: activeSource, health };
  const joined = network.sources.some((source) => source.id === 'wifi_client' && source.status === 'active');
  return sharing && health !== 'working' && joined ? { id: 'wifi_client', health } : null;
}

/** Whether the node's internet works, and through what. A connected upstream counts only once the hub's probe says it is online. */
export function internetStatus(network: NetworkState): InternetStatus {
  // The hub names the mesh as the source only while an exit node with working internet carries it.
  if (network.activeSource === 'mesh_gateway' && (!network.sharing || network.sharing.exitId !== null)) {
    const from = SOURCE_LABELS.mesh_gateway.short;
    return { from, health: 'working', tone: 'ok', text: `Internet from ${from}`, short: `Internet: ${from}` };
  }
  const upstream = probed(network);
  if (!upstream) return { from: null, health: 'none', tone: 'neutral', text: 'No internet', short: 'No internet' };
  const from = SOURCE_LABELS[upstream.id].short;
  switch (upstream.health) {
    case 'working':
      return { from, health: 'working', tone: 'ok', text: `Internet from ${from}`, short: `Internet: ${from}` };
    case 'sign_in':
      return { from, health: 'sign_in', tone: 'warn', text: `${from} needs a sign-in page`, short: `${from}: sign-in needed` };
    case 'down':
      return { from, health: 'down', tone: 'warn', text: `Connected to ${from}, no internet`, short: `${from}: no internet` };
    default:
      return { from, health: 'unchecked', tone: 'neutral', text: `Connected to ${from}, internet not checked yet`, short: `${from}: not checked` };
  }
}

/** Where the node's working internet comes from, in a few words; null when it has none that works. */
export function internetFrom(network: NetworkState): string | null {
  const status = internetStatus(network);
  return status.health === 'working' ? status.from : null;
}

export const ONLY_ADMIN = 'Only the Kaonic Admin can choose the exit node.';
export const OLD_HUB = 'Needs a newer hub';

/** The exit node this node takes internet through, by its short Reticulum id or as `name` has it; null while it takes none. */
export function exitName(sharing: NetworkSharing | null, name: NameNode = shortHash): string | null {
  return sharing?.exitId ? name(sharing.exitId) : null;
}

/**
 * The exit node's codename, as secondary text. The hub may not know it (null `exitCodename`):
 * the node list and the sharing view are asked next.
 */
export function exitCodename(sharing: NetworkSharing | null, peers: readonly Peer[] | undefined, view: NetworkSharingView | null | undefined): string | null {
  const id = sharing?.exitId ?? null;
  if (!id) return null;
  return sharing?.exitCodename || peers?.find((peer) => peer.id === id)?.codename || view?.nodes.find((node) => node.id === id)?.codename || null;
}

/**
 * The mesh source as the hub means it. Some hubs report `waiting` ("Not working") where nothing
 * is wrong: for a node with internet of its own, or while no exit node is chosen.
 */
function meshSourceState(status: PortStatus, detail: string, sharing: NetworkSharing | null): { status: PortStatus; detail: string } {
  if (status !== 'waiting' || !sharing) return { status, detail };
  if (sharing.role === 'own') return { status: 'standby', detail: 'Not needed: this node has internet of its own' };
  if (sharing.exits.length === 0) return { status: 'off', detail: 'No exit is chosen for the network' };
  return { status, detail };
}

/** Source cards, left of the node, top to bottom. The USB upstream sits after the other USB source. `exit` is the exit node's short id. */
export function sourceCards(network: NetworkState, exit: string | null = null): Card[] {
  const cards: Card[] = network.sources.map((source) =>
    source.id === 'mesh_gateway'
      ? meshSourceCard(network, source, exit)
      : {
          id: source.id,
          label: labelFor(source.id),
          enabled: source.enabled,
          status: source.status,
          detail: source.detail,
          clients: 0,
          locked: false,
          note: null,
          toggle: (enabled) => ({ kind: 'source', id: source.id, enabled }),
          mesh: source.id === 'wifi_client' ? cardMesh('wifi_client', source.mesh) : null,
        },
  );
  const usb = network.usbUpstream;
  if (usb) {
    const card: Card = {
      id: USB_UPSTREAM,
      label: SOURCE_LABELS[USB_UPSTREAM],
      enabled: usb.enabled,
      status: usb.status,
      detail: usb.detail,
      clients: 0,
      locked: false,
      note: null,
      toggle: (enabled) => ({ kind: 'usb', role: enabled ? 'upstream' : 'client' }),
      mesh: cardMesh(USB_UPSTREAM, usb.mesh),
    };
    const after = cards.findIndex((source) => source.id === 'usb_phone');
    cards.splice(after < 0 ? cards.length : after + 1, 0, card);
  }
  const upstream = probed(network);
  // USB tethering covers the phone too: its own card shows only once a hub turns it on.
  return cards
    .filter((card) => card.id !== 'usb_phone' || card.enabled)
    .map((card) => (card.id === upstream?.id && card.status === 'active' ? { ...card, internet: upstream.health } : card));
}

function meshSourceCard(network: NetworkState, source: NetworkState['sources'][number], exit: string | null): Card {
  const { status, detail } = meshSourceState(source.status, source.detail, network.sharing);
  const card: Card = {
    id: source.id,
    label: labelFor(source.id),
    enabled: source.enabled,
    status,
    // The hub's line may name the exit node by its codename: say its short id instead.
    detail: exit && status === 'active' ? `Through ${exit}` : detail,
    clients: 0,
    locked: false,
    note: null,
    toggle: (enabled) => ({ kind: 'source', id: source.id, enabled }),
    mesh: null,
  };
  if (!network.sharing) return { ...card, locked: true, note: OLD_HUB, unsupported: true };
  // An exit node shares its own internet: it takes none from the mesh and cannot switch that on.
  return network.sharing.role === 'exit' ? { ...card, enabled: false, status: 'off', detail: source.detail, locked: true } : card;
}

/** Consumer cards, right of the node, top to bottom. */
export function consumerCards(network: NetworkState): Card[] {
  return network.consumers.map((consumer) => {
    const card: Card = {
      id: consumer.id,
      label: labelFor(consumer.id),
      enabled: consumer.enabled,
      status: consumer.status,
      detail: consumer.detail,
      clients: consumer.clients,
      locked: false,
      note: null,
      toggle: (enabled) => ({ kind: 'consumer', id: consumer.id, enabled }),
      mesh: null,
    };
    if (consumer.id === 'mesh_peers' && !network.sharing) return { ...card, locked: true, note: OLD_HUB, unsupported: true };
    // The admin device signs the list of exit nodes.
    if (consumer.id === 'mesh_peers' && !network.sharing?.canEdit) return { ...card, locked: true, note: ONLY_ADMIN };
    if (consumer.id === 'usb_computer' && network.usbRole !== null) {
      // One USB port, always in one of its two roles: it leaves this one only by taking the other.
      return { ...card, toggle: (enabled) => ({ kind: 'usb', role: enabled ? 'client' : 'upstream' }) };
    }
    return card;
  });
}

export type CardDialog = 'networks' | 'hotspot' | 'exit';

/**
 * The settings a card opens. The Wi-Fi networks always, so one can be chosen before the client
 * is on; the exit nodes from both mesh ports, on hubs that share internet over the mesh; the
 * access point's while it is on.
 */
export function cardDialog(card: Pick<Card, 'id' | 'enabled' | 'unsupported'>): CardDialog | null {
  if (card.id === 'wifi_client') return 'networks';
  if ((card.id === 'mesh_gateway' || card.id === 'mesh_peers') && !card.unsupported) return 'exit';
  if (card.id === 'hotspot' && card.enabled) return 'hotspot';
  return null;
}

export const DIALOG_BUTTON: Record<CardDialog, string> = { networks: 'Choose network', hotspot: 'Name and password', exit: 'Choose exit node' };
