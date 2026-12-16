import { describe, expect, it } from 'vitest';
import type { NetworkSharing, NetworkState, WifiConfig } from '@/api';
import { consumerCards, internetStatus, ONLY_ADMIN, sourceCards, type Card } from './cards';
import { consumerWire, hubView, idleUsb, popupControls, portViews, signalBars, tileView, usbAddress, VIEWER_NOTE, type TileContext } from './tiles';

const state = (extra: Partial<NetworkState> = {}): NetworkState => ({
  activeSource: null,
  sources: [
    { id: 'wifi_client', enabled: false, status: 'off', detail: 'Off' },
    { id: 'mesh_gateway', enabled: false, status: 'off', detail: 'Off' },
  ],
  consumers: [
    { id: 'hotspot', enabled: false, status: 'off', detail: 'Off', clients: 0 },
    { id: 'usb_computer', enabled: true, status: 'waiting', detail: 'No computer on USB', clients: 0 },
    { id: 'mesh_peers', enabled: false, status: 'off', detail: 'Off', clients: 0 },
  ],
  lan: { mode: 'auto', address: '10.78.23.1', prefix: 24, subnet: '10.78.23.0/24', setupAddress: '192.168.10.1', conflict: null, detail: null },
  usbRole: 'client',
  usbUpstream: { enabled: false, status: 'off', detail: 'Off' },
  sharing: null,
  ...extra,
});

const wifi = (client: Partial<WifiConfig['client']>, ssid = 'Kaonic'): WifiConfig => ({
  client: { state: 'off', ssid: null, signalDbm: null, address: null, pinned: null, attempt: null, scannedTs: null, fault: null, ...client },
  saved: [],
  hotspot: { enabled: true, ssid, password: null, open: false },
  antenna: 'internal',
  antennaSupported: false,
});

const EXIT = '7b16e4c2a90f4d1e8c3b5a6f2d10baed';
const context: TileContext = { exit: null, online: false };
const source = (network: NetworkState, id: string, exit: string | null = null) => sourceCards(network, exit).find((card) => card.id === id)!;
const consumer = (network: NetworkState, id: string) => consumerCards(network).find((card) => card.id === id)!;
const centre = (network: NetworkState, identityHash: string | null, exit: string | null) => hubView(network, internetStatus(network), identityHash, exit);

describe('network tiles', () => {
  it('draws Wi-Fi signal in four steps', () => {
    expect([-45, -60, -61, -70, -75, -80, -81, -95].map(signalBars)).toEqual([4, 4, 3, 3, 2, 2, 1, 1]);
    expect(signalBars(null)).toBeNull();
  });

  it('shows the Wi-Fi client as its network, searching, or off', () => {
    const on = state({ activeSource: 'wifi_client', sources: [{ id: 'wifi_client', enabled: true, status: 'active', detail: '"Office" at -58 dBm' }] });
    const card = source(on, 'wifi_client');
    // The hub's Wi-Fi state is read first.
    expect(tileView(card, 'source', { ...context, online: true, wifi: wifi({ state: 'connected', ssid: 'Office', signalDbm: -72 }) })).toMatchObject({
      title: 'Wi-Fi STA',
      bottom: 'Office',
      bars: 2,
      state: 'active',
      word: 'Online',
    });
    // Before it is read, the hub's own line, and no signal.
    expect(tileView(card, 'source', { ...context, online: true })).toMatchObject({ bottom: '"Office" at -58 dBm', bars: null });

    const searching = state({ sources: [{ id: 'wifi_client', enabled: true, status: 'waiting', detail: 'No saved network in range' }] });
    expect(tileView(source(searching, 'wifi_client'), 'source', { ...context, wifi: wifi({ state: 'searching' }) })).toMatchObject({
      bottom: 'Searching…',
      bars: null,
      state: 'warn',
      word: 'Needs attention',
      reason: 'No saved network in range',
    });
    expect(tileView(source(state(), 'wifi_client'), 'source', context)).toMatchObject({ bottom: 'Off', bars: 0, state: 'off', word: 'Off' });
  });

  it('says on the Wi-Fi tile that the joined network has no internet, as the hub reports it', () => {
    // The hub names no source once the probe fails, though the client stays joined.
    const down = state({
      activeSource: null,
      sources: [{ id: 'wifi_client', enabled: true, status: 'active', detail: '"Office" at -58 dBm' }],
      sharing: { generation: 0, exits: [], role: 'none', exitId: null, exitCodename: null, internet: 'offline', canEdit: true },
    });
    const joined = { ...context, wifi: wifi({ state: 'connected', ssid: 'Office', signalDbm: -58 }) };
    expect(tileView(source(down, 'wifi_client'), 'source', joined)).toMatchObject({ bottom: 'No internet · Office', state: 'warn', word: 'No internet' });
    const portal = state({ ...down, sharing: { ...down.sharing!, internet: 'needs_sign_in' } });
    expect(tileView(source(portal, 'wifi_client'), 'source', joined)).toMatchObject({ bottom: 'Sign-in needed · Office', state: 'warn', word: 'Sign-in needed' });
    expect(centre(portal, null, null)).toMatchObject({ line: 'Wi-Fi: sign-in needed', state: 'warn' });
  });

  it('shows USB tethering connected with its address, waiting, or off', () => {
    const tether = (usbUpstream: NetworkState['usbUpstream']) => tileView(source(state({ usbRole: 'upstream', usbUpstream }), 'usb_computer_internet'), 'source', context);
    expect(tether({ enabled: true, status: 'active', detail: 'Connected (192.168.7.2)' })).toMatchObject({ title: 'USB tethering', bottom: 'Connected · 192.168.7.2', state: 'active' });
    expect(tether({ enabled: true, status: 'waiting', detail: 'Waiting for tethering (not saved yet)' })).toMatchObject({ bottom: 'Waiting for tethering', state: 'warn' });
    expect(tether({ enabled: false, status: 'off', detail: 'Off' })).toMatchObject({ bottom: 'Off', state: 'off' });
    expect(usbAddress('Connected (192.168.7.1)')).toBe('192.168.7.1');
    expect(usbAddress('Nothing on USB')).toBeNull();
  });

  it('names the exit node by its short id', () => {
    const sharing: NetworkSharing = { generation: 2, exits: [EXIT], role: 'user', exitId: EXIT, exitCodename: 'savj8q5e', internet: 'offline', canEdit: false };
    const through = state({ activeSource: 'mesh_gateway', sharing, sources: [{ id: 'mesh_gateway', enabled: true, status: 'active', detail: 'Through savj8q5e' }] });
    expect(tileView(source(through, 'mesh_gateway', '7b16..baed'), 'source', { ...context, exit: '7b16..baed', online: true })).toMatchObject({ title: 'Mesh', bottom: 'via 7b16..baed', state: 'active' });
    const own = state({ sharing: { ...sharing, role: 'own', exitId: null }, sources: [{ id: 'mesh_gateway', enabled: true, status: 'standby', detail: 'Not needed' }] });
    expect(tileView(source(own, 'mesh_gateway'), 'source', context)).toMatchObject({ bottom: 'Standby', state: 'on', word: 'Standby' });
    expect(centre(through, 'aa218405d913034dad13901206590ff9', '7b16..baed')).toEqual({ id: 'aa21..0ff9', subnet: '10.78.23.0/24', line: 'Internet via 7b16..baed', state: 'active' });
  });

  it('shows who gets connected in a few words', () => {
    const network = state({
      consumers: [
        { id: 'hotspot', enabled: true, status: 'active', detail: 'Field (open, no password)', clients: 3 },
        { id: 'usb_computer', enabled: true, status: 'active', detail: 'A computer is on USB', clients: 1 },
        { id: 'mesh_peers', enabled: true, status: 'active', detail: 'Sharing', clients: 4 },
      ],
      sharing: { generation: 1, exits: ['me'], role: 'exit', exitId: null, exitCodename: null, internet: 'online', canEdit: true },
    });
    const view = (id: string) => tileView(consumer(network, id), 'consumer', { ...context, online: true });
    expect(tileView(consumer(network, 'hotspot'), 'consumer', { ...context, online: true, wifi: wifi({}, 'Field') })).toMatchObject({ title: 'Wi-Fi AP', bottom: 'Field · 3 clients', word: 'Sharing', state: 'active' });
    expect(view('usb_computer')).toMatchObject({ title: 'USB sharing', bottom: '1 client' });
    expect(view('mesh_peers')).toMatchObject({ title: 'Exit node', bottom: 'Sharing with 4 nodes' });
    // Connected devices but no internet: in use, said plainly.
    expect(tileView(consumer(network, 'hotspot'), 'consumer', context)).toMatchObject({ state: 'active', word: 'Connected', reason: expect.stringContaining('No internet to pass on') });
  });

  it('treats USB sharing with nothing plugged in as normal, not a fault', () => {
    const idle = consumer(state(), 'usb_computer');
    expect(tileView(idle, 'consumer', context)).toMatchObject({ bottom: 'Nothing connected', state: 'on', word: 'Standby' });
    expect(consumerWire(idle, true)).toBe('off');
    expect(idleUsb(idle)).toBe(true);
    // The header and the notifications read the same state: nothing to flag on a default board.
    expect(portViews(state()).filter(({ view }) => view.state === 'warn')).toEqual([]);
    const searching = state({ sources: [{ id: 'wifi_client', enabled: true, status: 'waiting', detail: 'No saved network in range' }] });
    expect(portViews(searching).filter(({ view }) => view.state === 'warn').map(({ view }) => view.title)).toEqual(['Wi-Fi STA']);
    expect(tileView(consumer(state(), 'mesh_peers'), 'consumer', context)).toMatchObject({ bottom: 'Off', state: 'off' });
  });

  it('warns on the centre tile for a clashing client network', () => {
    expect(centre(state({ lan: { ...state().lan, conflict: 'peer' } }), null, null)).toMatchObject({ id: null, line: 'No internet', state: 'warn' });
  });
});

describe('tile popups', () => {
  const card = (extra: Partial<Card>) => ({ ...source(state(), 'wifi_client'), ...extra });

  it('lets only an admin use the switch, and never a locked one', () => {
    expect(popupControls(card({}), true, false)).toEqual({ switchDisabled: false, note: null, action: 'networks' });
    expect(popupControls(card({}), false, false)).toMatchObject({ switchDisabled: true, note: VIEWER_NOTE, action: 'networks' });
    expect(popupControls(card({}), true, true).switchDisabled).toBe(true);
    expect(popupControls(card({ locked: true, note: 'Needs a newer hub' }), true, false)).toMatchObject({ switchDisabled: true, note: 'Needs a newer hub' });
  });

  it('offers the settings each tile had', () => {
    const sharing: NetworkSharing = { generation: 1, exits: [], role: 'none', exitId: null, exitCodename: null, internet: 'online', canEdit: true };
    const network = state({ sharing, consumers: [{ id: 'hotspot', enabled: true, status: 'active', detail: 'Kaonic', clients: 0 }, { id: 'mesh_peers', enabled: false, status: 'off', detail: 'Off', clients: 0 }] });
    expect(popupControls(consumer(network, 'hotspot'), true, false).action).toBe('hotspot');
    expect(popupControls(source(network, 'mesh_gateway'), true, false).action).toBe('exit');
    // An exit node's Mesh switch is locked, but the chooser still opens from it.
    const exit = state({ ...network, sharing: { ...sharing, role: 'exit', exits: ['me'] } });
    expect(popupControls(source(exit, 'mesh_gateway'), true, false)).toMatchObject({ switchDisabled: true, action: 'exit' });
    // Only the Kaonic Admin makes this node an exit node.
    const member = state({ ...network, sharing: { ...sharing, canEdit: false } });
    expect(popupControls(consumer(member, 'mesh_peers'), true, false)).toMatchObject({ switchDisabled: true, note: ONLY_ADMIN, action: 'exit' });
  });
});
