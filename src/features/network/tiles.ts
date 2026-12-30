import type { LucideIcon } from 'lucide-react';
import type { NetworkState, PortStatus, WifiConfig } from '@/api';
import type { NameNode } from '@/data/nodeLabel';
import { shortHash } from '@/lib/format';
import type { Tone } from '@/ui';
import { cardDialog, consumerCards, exitName, internetStatus, sourceCards, type Card, type CardDialog, type InternetStatus } from './cards';
import { USB_UPSTREAM } from './labels';

/*
 * What each tile on the Network page shows: a short title, one bottom line and
 * its border state, plus what its popup offers. Pure, so it is tested without a browser.
 */

/** `off`: muted. `on`: switched on, nothing through it now. `active`: in use. `warn`: on but not working. */
export type TileState = 'off' | 'on' | 'active' | 'warn';

/** How a wire is drawn: `flow` carries internet, `linked` is connected and idle, `broken` is on but not working. */
export type WireState = 'flow' | 'linked' | 'broken' | 'off';

export interface TileView {
  title: string;
  icon: LucideIcon;
  bottom: string;
  state: TileState;
  /** The status word (Online, Sharing, Standby, Needs attention, Off) and its tone. */
  word: string;
  tone: Tone;
  /** The full line behind the word. */
  reason: string;
  /** Wi-Fi client only: signal strength in bars, 0 to 4; null when unknown. */
  bars?: number | null;
}

/** Four steps of signal strength, the way a phone shows it. */
export function signalBars(dbm: number | null | undefined): number | null {
  if (dbm === null || dbm === undefined) return null;
  if (dbm >= -60) return 4;
  if (dbm >= -70) return 3;
  if (dbm >= -80) return 2;
  return 1;
}

/** The probed upstream flows only while its internet is known to work. */
export function sourceWire(card: Card): WireState {
  if (card.internet && card.internet !== 'working') return card.internet === 'unchecked' ? 'linked' : 'broken';
  return ({ active: 'flow', standby: 'linked', waiting: 'broken', off: 'off' } as const)[card.status];
}

/** A consumer is only fed internet if this device has some; USB sharing with nothing plugged in just waits. */
export function consumerWire(card: Card, online: boolean): WireState {
  if (card.status === 'active') return online ? 'flow' : 'linked';
  if (card.status === 'waiting' && !idleUsb(card)) return 'broken';
  return 'off';
}

/** The default USB port with nothing on it: normal, not a fault. */
export const idleUsb = (port: { id: string; status: PortStatus; clients: number }) => port.id === 'usb_computer' && port.status === 'waiting' && port.clients === 0;

/** The network the Wi-Fi client is on and its signal; nothing while the hub's Wi-Fi state is not read. */
export function wifiJoined(wifi: WifiConfig | undefined): { ssid: string | null; dbm: number | null } {
  return wifi?.client.state === 'connected' ? { ssid: wifi.client.ssid, dbm: wifi.client.signalDbm } : { ssid: null, dbm: null };
}

/** The address in a USB tethering line such as `Connected (192.168.7.2)`; the hub has no field for it. */
export function usbAddress(detail: string): string | null {
  return /\b(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(detail)?.[1] ?? null;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function wifiBottom(card: Card, wifi: WifiConfig | undefined): string {
  // Before the Wi-Fi state is read, the hub's own line.
  if (!wifi) return card.detail;
  const client = wifi.client;
  if (client.state === 'connected' && client.ssid) return client.ssid;
  if (client.fault) return 'Not working';
  if (client.state === 'connecting' && client.ssid) return `Joining ${client.ssid}`;
  return 'Searching…';
}

/** A joined upstream whose internet does not work says that first: the tile has room for little else. */
const NO_INTERNET = { sign_in: 'Sign-in needed', down: 'No internet' } as const;

function bottomLine(card: Card, wifi: WifiConfig | undefined, exit: string | null): string {
  if (!card.enabled) return 'Off';
  switch (card.id) {
    case 'wifi_client': {
      const line = wifiBottom(card, wifi);
      return card.internet === 'sign_in' || card.internet === 'down' ? `${NO_INTERNET[card.internet]} · ${line}` : line;
    }
    case USB_UPSTREAM: {
      if (card.internet === 'sign_in' || card.internet === 'down') return NO_INTERNET[card.internet];
      if (card.status === 'active') {
        const address = usbAddress(card.detail);
        return address ? `Connected · ${address}` : 'Connected';
      }
      // The hub marks a role it has not saved yet in its line; the popup says it in full.
      return card.detail.replace(/\s*\(not saved yet\)$/, '') || 'Waiting for tethering';
    }
    case 'mesh_gateway':
      if (card.status === 'active' && exit) return `via ${exit}`;
      return card.status === 'waiting' ? 'No exit node in reach' : 'Standby';
    case 'hotspot': {
      const name = wifi?.hotspot.ssid || card.detail;
      return card.clients > 0 ? `${name} · ${plural(card.clients, 'client', 'clients')}` : name;
    }
    case 'usb_computer':
      return card.clients > 0 ? plural(card.clients, 'client', 'clients') : 'Nothing connected';
    case 'mesh_peers':
      return card.status === 'active' ? `Sharing with ${plural(card.clients, 'node', 'nodes')}` : card.status === 'waiting' ? 'No internet to share' : 'Standby';
    default:
      return card.status === 'active' ? 'Online' : card.detail;
  }
}

/** What the probed upstream says when its internet does not work. */
const UPSTREAM_STATUS = {
  sign_in: { word: 'Sign-in needed', reason: 'Connected, but the network asks for its sign-in page first.' },
  down: { word: 'No internet', reason: 'Connected, but the network has no internet.' },
} as const;

/** One status vocabulary: Online or Sharing while in use, Connected, Standby, what is wrong (Sign-in needed, No internet, Needs attention) with its reason, Off. */
function status(card: Card, wire: WireState, side: 'source' | 'consumer', online: boolean, unchecked: boolean): Pick<TileView, 'state' | 'word' | 'tone' | 'reason'> {
  const internet = card.internet;
  if (internet === 'sign_in' || internet === 'down') return { state: 'warn', tone: 'warn', ...UPSTREAM_STATUS[internet] };
  if (internet === 'unchecked') return { state: 'on', word: 'Connected', tone: 'neutral', reason: 'Internet not checked yet' };
  if (card.status === 'active') {
    if (side === 'consumer' && !online) return { state: 'active', word: 'Connected', tone: 'neutral', reason: `${card.detail}. ${unchecked ? 'Internet not checked yet' : 'No internet to pass on'}.` };
    return { state: 'active', word: side === 'source' ? 'Online' : 'Sharing', tone: 'ok', reason: card.detail };
  }
  if (wire === 'broken') return { state: 'warn', word: 'Needs attention', tone: 'warn', reason: card.detail };
  if (card.enabled) return { state: 'on', word: 'Standby', tone: 'neutral', reason: card.detail };
  return { state: 'off', word: 'Off', tone: 'neutral', reason: card.detail };
}

export interface TileContext {
  wifi?: WifiConfig;
  /** The exit this node takes internet through, as a short id. */
  exit: string | null;
  /** This node's internet works. */
  online: boolean;
  /** This node's internet is not checked yet. */
  unchecked?: boolean;
}

export function tileView(card: Card, side: 'source' | 'consumer', context: TileContext): TileView {
  const wire = side === 'source' ? sourceWire(card) : consumerWire(card, context.online);
  const view: TileView = {
    title: card.label.title,
    icon: card.label.icon,
    bottom: bottomLine(card, context.wifi, context.exit),
    ...status(card, wire, side, context.online, context.unchecked ?? false),
  };
  if (card.id === 'wifi_client') view.bars = card.enabled ? signalBars(wifiJoined(context.wifi).dbm) : 0;
  return view;
}

/** Every port as its tile, for places that sum the ports up without the Wi-Fi details. */
export function portViews(network: NetworkState): Array<{ card: Card; view: TileView }> {
  const context: TileContext = { exit: exitName(network.sharing), online: internetStatus(network).health === 'working' };
  return [
    ...sourceCards(network, context.exit).map((card) => ({ card, view: tileView(card, 'source', context) })),
    ...consumerCards(network).map((card) => ({ card, view: tileView(card, 'consumer', context) })),
  ];
}

export interface HubView {
  /** This node's name: its short Reticulum id unless another was chosen. */
  id: string | null;
  subnet: string;
  line: string;
  state: TileState;
}

/** The centre tile: this device, its network and one line on its internet. `exit` is the exit node's short id. */
export function hubView(network: NetworkState, internet: InternetStatus, identityHash: string | null, exit: string | null, name: NameNode = shortHash): HubView {
  const working = internet.health === 'working';
  const line = working ? `Internet via ${network.activeSource === 'mesh_gateway' && exit ? exit : internet.from}` : internet.short;
  const warn = network.lan.conflict !== null || internet.tone === 'warn' || network.sharing?.role === 'standby' || (network.sharing?.role === 'user' && !exit);
  return { id: identityHash ? name(identityHash) : null, subnet: network.lan.subnet, line, state: warn ? 'warn' : working ? 'active' : 'on' };
}

export const VIEWER_NOTE = 'Sign in as admin to change this.';

export interface PopupControls {
  switchDisabled: boolean;
  /** Why the switch cannot be used, if it cannot. */
  note: string | null;
  /** The settings it opens; viewers may look at them too. */
  action: CardDialog | null;
}

/** What a tile's popup lets the session do. */
export function popupControls(card: Card, canChange: boolean, busy: boolean): PopupControls {
  return {
    switchDisabled: busy || card.locked || !canChange,
    note: card.note ?? (canChange ? null : VIEWER_NOTE),
    action: cardDialog(card),
  };
}
