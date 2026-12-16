import { describe, expect, it } from 'vitest';
import type { NetworkSharing, NetworkState, Peer } from '@/api';
import { cardDialog, consumerCards, exitCodename, exitName, internetFrom, ONLY_ADMIN, sourceCards } from './cards';
import { labelFor } from './labels';

const state = (extra: Partial<NetworkState> = {}): NetworkState => ({
  activeSource: null,
  sources: [
    { id: 'wifi_client', enabled: false, status: 'off', detail: 'Off' },
    { id: 'usb_phone', enabled: false, status: 'off', detail: 'Off' },
    { id: 'mesh_gateway', enabled: true, status: 'active', detail: 'Through kaon6v72' },
  ],
  consumers: [
    { id: 'hotspot', enabled: true, status: 'active', detail: 'Kaonic', clients: 2 },
    { id: 'usb_computer', enabled: true, status: 'active', detail: 'A computer is on USB', clients: 1 },
    { id: 'mesh_peers', enabled: false, status: 'off', detail: 'Off', clients: 0 },
  ],
  lan: { mode: 'auto', address: '10.78.23.1', prefix: 24, subnet: '10.78.23.0/24', setupAddress: '192.168.10.1', conflict: null, detail: null },
  usbRole: 'client',
  usbUpstream: { enabled: false, status: 'off', detail: 'Off' },
  sharing: null,
  ...extra,
});

const card = (cards: ReturnType<typeof sourceCards>, id: string) => cards.find((item) => item.id === id)!;

describe('network cards', () => {
  it('puts the USB upstream card after the other USB source', () => {
    expect(sourceCards(state()).map((item) => item.id)).toEqual(['wifi_client', 'usb_computer_internet', 'mesh_gateway']);
  });

  it('treats the two USB cards as one port in one of two roles', () => {
    const client = state();
    const upstream = card(sourceCards(client), 'usb_computer_internet');
    const computer = card(consumerCards(client), 'usb_computer');
    // The left card picks the upstream role, and back.
    expect(upstream.toggle(true)).toEqual({ kind: 'usb', role: 'upstream' });
    expect(upstream.toggle(false)).toEqual({ kind: 'usb', role: 'client' });
    // The right card mirrors it: switching it off takes the upstream role.
    expect(computer.locked).toBe(false);
    expect(computer.toggle(false)).toEqual({ kind: 'usb', role: 'upstream' });

    const taken = state({
      usbRole: 'upstream',
      usbUpstream: { enabled: true, status: 'active', detail: 'Internet from the computer on USB (192.168.7.1)' },
      consumers: [{ id: 'usb_computer', enabled: false, status: 'off', detail: 'The USB port takes internet from the computer', clients: 0 }],
    });
    const back = card(consumerCards(taken), 'usb_computer');
    expect(back.locked).toBe(false);
    expect(back.toggle(true)).toEqual({ kind: 'usb', role: 'client' });
  });

  it('keeps the plain USB switch on hubs that do not report the role', () => {
    const old = state({ usbRole: null, usbUpstream: null });
    expect(sourceCards(old).map((item) => item.id)).not.toContain('usb_computer_internet');
    const computer = card(consumerCards(old), 'usb_computer');
    expect(computer.locked).toBe(false);
    expect(computer.toggle(false)).toEqual({ kind: 'consumer', id: 'usb_computer', enabled: false });
  });

  it('lets only the Kaonic Admin choose the exit node', () => {
    const sharing: NetworkSharing = { generation: 3, exits: [], role: 'none', exitId: null, exitCodename: null, internet: 'unknown', canEdit: true };
    const exit = (canEdit: boolean) => card(consumerCards(state({ sharing: { ...sharing, canEdit } })), 'mesh_peers');
    expect(exit(false)).toMatchObject({ locked: true, note: ONLY_ADMIN });
    expect(exit(true).locked).toBe(false);
    expect(exit(true).toggle(true)).toEqual({ kind: 'consumer', id: 'mesh_peers', enabled: true });
  });

  it('counts a computer on USB as internet, though hubs do not name it as the source', () => {
    const viaUsb = state({ usbRole: 'upstream', usbUpstream: { enabled: true, status: 'active', detail: '' } });
    expect(internetFrom(viaUsb)).toBe('USB tethering');
    expect(internetFrom(state({ activeSource: 'mesh_gateway' }))).toBe('mesh');
    expect(internetFrom(state())).toBeNull();
  });

  it('names the exit by its short id, with the codename as secondary text', () => {
    const exitId = '5f1c9a0be27d4c318a66d0f4b9e3a172';
    const sharing: NetworkSharing = { generation: 3, exits: [exitId], role: 'user', exitId, exitCodename: null, internet: 'offline', canEdit: false };
    const view = { generation: 3, exits: [exitId], optOut: [], canEdit: false, nodes: [{ id: exitId, codename: 'kaonview', generation: 3, role: 'exit' as const, internet: 'online' as const, applied: true, error: null, lastHeardTs: 1 }] };
    const peers = [{ id: exitId, codename: 'kaonpeer' } as Peer];
    expect(exitName({ ...sharing, exitCodename: 'kaonhub1' })).toBe('5f1c..a172');
    expect(exitName(null)).toBeNull();
    expect(exitCodename({ ...sharing, exitCodename: 'kaonhub1' }, peers, view)).toBe('kaonhub1');
    expect(exitCodename(sharing, peers, view)).toBe('kaonpeer');
    expect(exitCodename(sharing, [], view)).toBe('kaonview');
    expect(exitCodename(sharing, undefined, null)).toBeNull();

    // The Mesh card says it too, in place of the hub's line.
    const mesh = sourceCards(state({ sharing: { ...sharing, exitCodename: 'kaonhub1' } }), exitName(sharing)).find((item) => item.id === 'mesh_gateway')!;
    expect(mesh.detail).toBe('Through 5f1c..a172');
  });

  it('shows mesh internet off and locked while this node is the exit, but not as a standby exit', () => {
    const sharing: NetworkSharing = { generation: 3, exits: ['me'], role: 'exit', exitId: null, exitCodename: null, internet: 'online', canEdit: true };
    const exit = sourceCards(state({ sharing })).find((item) => item.id === 'mesh_gateway')!;
    expect(exit).toMatchObject({ enabled: false, status: 'off', locked: true, note: null });
    const standby = sourceCards(state({ sharing: { ...sharing, role: 'standby' } })).find((item) => item.id === 'mesh_gateway')!;
    expect(standby).toMatchObject({ enabled: true, locked: false });
  });

  it('opens the Wi-Fi networks whether the client is connected or off, and the exit nodes from both mesh tiles', () => {
    expect(cardDialog({ id: 'wifi_client', enabled: true })).toBe('networks');
    expect(cardDialog({ id: 'wifi_client', enabled: false })).toBe('networks');
    // On or off, on an exit node too: the list is always there to read, and for the admin to change.
    expect(cardDialog({ id: 'mesh_gateway', enabled: true })).toBe('exit');
    expect(cardDialog({ id: 'mesh_gateway', enabled: false })).toBe('exit');
    expect(cardDialog({ id: 'mesh_peers', enabled: false })).toBe('exit');
    expect(cardDialog({ id: 'mesh_gateway', enabled: false, unsupported: true })).toBeNull();
    expect(cardDialog({ id: 'hotspot', enabled: false })).toBeNull();
    expect(cardDialog({ id: 'hotspot', enabled: true })).toBe('hotspot');
  });

  it('gives each port one name', () => {
    expect(labelFor('wifi_client').title).toBe('Wi-Fi STA');
    expect(labelFor('hotspot').title).toBe('Wi-Fi AP');
    expect(labelFor('mesh_peers').title).toBe('Exit node');
  });

  it('offers the mesh switch on the upstream ports of hubs that map them', () => {
    const mesh = { enabled: true, network: '192.168.1.0/24', mapped: '10.79.63.0/24', detail: 'Reachable.' };
    const cards = sourceCards(
      state({
        sources: [{ id: 'wifi_client', enabled: true, status: 'active', detail: '"Office"', mesh }, { id: 'mesh_gateway', enabled: true, status: 'active', detail: 'Through kaon6v72' }],
        usbUpstream: { enabled: true, status: 'active', detail: 'Computer', mesh: { ...mesh, network: '192.168.7.0/24', mapped: '10.79.12.0/24' } },
      }),
    );
    expect(card(cards, 'wifi_client').mesh).toMatchObject(mesh);
    expect(card(cards, 'wifi_client').mesh!.toggle(false)).toEqual({ kind: 'expose', id: 'wifi_client', enabled: false });
    expect(card(cards, 'usb_computer_internet').mesh!.toggle(true)).toEqual({ kind: 'expose', id: 'usb_computer_internet', enabled: true });
    expect(card(cards, 'mesh_gateway').mesh).toBeNull();
    // Older hubs: no switch.
    expect(card(sourceCards(state()), 'wifi_client').mesh).toBeNull();
  });
});
