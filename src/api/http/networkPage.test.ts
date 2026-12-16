import { describe, expect, it } from 'vitest';
import { cardDialog, consumerCards, exitName, internetFrom, internetStatus, OLD_HUB, sourceCards } from '@/features/network/cards';
import { riskyChange, sharingLine, toggleError } from '@/features/network/changes';
import { exitError } from '@/features/network/ExitDialog';
import { CONSUMER_LABELS, HUB_HELP, labelFor, SOURCE_LABELS, type PortId } from '@/features/network/labels';
import { pickerNodes } from '@/features/network/nodeSearch';
import { sourceWire, tileView } from '@/features/network/tiles';
import { ApiError } from '../errors';
import { toNetwork, toSharingView } from './convert';
import type { WireNetworkState, WireSharingView } from './wire';

/* The Network page's decisions, fed with what hubs really send: wire JSON through the converters. */

const EXIT = '5f1c9a0be27d4c318a66d0f4b9e3a172';
const SELF = 'aa218405d913034dad13901206590ff9';

const port = (id: string, enabled: boolean, status: string, detail: string, clients?: number) => ({ id, enabled, status: status as 'off', detail, ...(clients === undefined ? {} : { clients }) });

/** `GET /network` as the hub serialises it, with this node's sharing part. */
function wire(sharing: WireNetworkState['sharing'], extra: Partial<WireNetworkState> = {}): WireNetworkState {
  return {
    active_source: 'wifi_client',
    sources: [port('wifi_client', true, 'active', '"Office" at -58 dBm'), port('usb_phone', false, 'off', 'Off'), port('mesh_gateway', true, 'off', 'No exit is chosen for the network')],
    consumers: [port('hotspot', true, 'active', 'Kaonic', 0), port('usb_computer', true, 'waiting', 'No computer on USB', 0), port('mesh_peers', false, 'off', 'Off', 0)],
    lan: { mode: 'auto', address: '10.78.23.1', prefix: 24, subnet: '10.78.23.0/24', setup_address: '192.168.10.1', conflict: null },
    usb_role: 'client',
    usb_upstream: { id: 'usb_computer_internet', enabled: false, status: 'off', detail: 'Off' },
    sharing,
    ...extra,
  };
}

const sharing = (extra: Partial<NonNullable<WireNetworkState['sharing']>> = {}): NonNullable<WireNetworkState['sharing']> => ({
  generation: 0,
  exits: [],
  role: 'own',
  exit_id: null,
  exit_codename: null,
  internet: 'online',
  can_edit: true,
  ...extra,
});

const mesh = (network: ReturnType<typeof toNetwork>) => sourceCards(network).find((card) => card.id === 'mesh_gateway')!;

describe('the Network page on what hubs send', () => {
  it('generation 0, own internet: working once probed, mesh not needed, nothing broken', () => {
    const network = toNetwork(wire(sharing(), { sources: [port('wifi_client', true, 'active', '"Office"'), port('mesh_gateway', true, 'standby', 'Not needed: this node has internet of its own')] }));
    expect(internetStatus(network)).toMatchObject({ health: 'working', text: 'Internet from Wi-Fi' });
    expect(mesh(network)).toMatchObject({ status: 'standby', detail: 'Not needed: this node has internet of its own' });
    expect(sharingLine(network.sharing, null)).toMatchObject({ text: 'Uses its own internet' });
    // Hubs that still say `waiting` for these get the same reading.
    const older = toNetwork(wire(sharing(), { sources: [port('mesh_gateway', true, 'waiting', 'Not needed: this node has internet of its own')] }));
    expect(mesh(older).status).toBe('standby');
    const noExit = toNetwork(wire(sharing({ role: 'none' }), { sources: [port('mesh_gateway', true, 'waiting', 'No exit is chosen for the network')] }));
    expect(mesh(noExit)).toMatchObject({ status: 'off', detail: 'No exit is chosen for the network' });
  });

  it('never shows internet as working before the probe says so', () => {
    const at = (internet: string, extra: Partial<WireNetworkState> = {}) => internetStatus(toNetwork(wire(sharing({ internet }), extra)));
    expect(at('unknown')).toMatchObject({ health: 'unchecked', tone: 'neutral', text: 'Connected to Wi-Fi, internet not checked yet' });
    // The hub stops naming Wi-Fi as the source once its probe fails; the client stays joined.
    const failing = { active_source: null };
    expect(at('offline', failing)).toMatchObject({ health: 'down', tone: 'warn', text: 'Connected to Wi-Fi, no internet' });
    expect(at('needs_sign_in', failing).text).toBe('Wi-Fi needs a sign-in page');
    // No joined upstream at all is simply no internet.
    expect(at('offline', { active_source: null, sources: [port('wifi_client', true, 'waiting', 'No saved network in range')] }).health).toBe('none');
    // Over USB tethering the sign-in page is the computer's network, not Wi-Fi.
    const usb = { active_source: null, usb_role: 'upstream' as const, usb_upstream: { id: 'usb_computer_internet', enabled: true, status: 'active' as const, detail: 'Internet from the computer on USB (192.168.7.2)' } };
    expect(at('needs_sign_in', usb).text).toBe('USB tethering needs a sign-in page');
    expect(at('online', usb)).toMatchObject({ health: 'working', from: 'USB tethering' });
    expect(internetFrom(toNetwork(wire(sharing({ internet: 'unknown' }))))).toBeNull();
    // The upstream card carries the probe's word, so its wire does not flow on a sign-in page.
    const card = (internet: string, extra: Partial<WireNetworkState> = {}) => sourceCards(toNetwork(wire(sharing({ internet }), extra))).find((item) => item.id === 'wifi_client')!;
    expect(card('online').internet).toBe('working');
    expect(card('unknown').internet).toBe('unchecked');
    const portal = card('needs_sign_in', failing);
    expect(portal.internet).toBe('sign_in');
    expect(sourceWire(portal)).toBe('broken');
    expect(tileView(portal, 'source', { exit: null, online: false })).toMatchObject({ state: 'warn', word: 'Sign-in needed', bottom: expect.stringMatching(/^Sign-in needed/) });
    expect(tileView(card('offline', failing), 'source', { exit: null, online: false })).toMatchObject({ state: 'warn', word: 'No internet' });
    // Internet through the mesh while Wi-Fi sits behind a sign-in page: the Wi-Fi tile still says so.
    const viaMesh = card('needs_sign_in', { active_source: 'mesh_gateway' });
    expect(viaMesh.internet).toBe('sign_in');
    // Hubs without the probe are taken at their word.
    expect(sourceCards(toNetwork(wire(undefined))).find((item) => item.id === 'wifi_client')!.internet).toBe('working');
  });

  it('a user with no exit in reach: no exit is named, not even the first listed', () => {
    const network = toNetwork(
      wire(sharing({ generation: 4, exits: [EXIT], role: 'user', exit_id: null, internet: 'offline' }), {
        active_source: null,
        sources: [port('wifi_client', false, 'off', 'Off'), port('mesh_gateway', true, 'waiting', 'No exit with working internet is in reach')],
      }),
    );
    expect(exitName(network.sharing)).toBeNull();
    expect(internetStatus(network).health).toBe('none');
    expect(sharingLine(network.sharing, null)).toEqual({ text: 'No exit node with working internet in reach', tone: 'warn' });
    expect(mesh(network)).toMatchObject({ status: 'waiting', detail: 'No exit with working internet is in reach' });
  });

  it('a user through an exit, and the exit itself', () => {
    const user = toNetwork(
      wire(sharing({ generation: 4, exits: [EXIT], role: 'user', exit_id: EXIT, exit_codename: 'kaonridg', internet: 'offline' }), {
        active_source: 'mesh_gateway',
        sources: [port('mesh_gateway', true, 'active', `Through ${EXIT.slice(0, 8)}`)],
      }),
    );
    expect(internetStatus(user)).toMatchObject({ health: 'working', from: 'mesh' });
    expect(sourceCards(user, exitName(user.sharing)).find((card) => card.id === 'mesh_gateway')!.detail).toBe('Through 5f1c..a172');
    const exit = toNetwork(wire(sharing({ generation: 4, exits: [SELF], role: 'exit' }), { sources: [port('mesh_gateway', true, 'off', 'Off while this node is the exit: it shares its own internet')] }));
    expect(mesh(exit)).toMatchObject({ status: 'off', enabled: false, locked: true, detail: 'Off while this node is the exit: it shares its own internet' });
    // The exit node cannot take mesh internet, but its admin still opens the chooser from the tile.
    expect(cardDialog(mesh(exit))).toBe('exit');
    expect(sharingLine(exit.sharing, null)?.tone).toBe('neutral');
    const standby = toNetwork(wire(sharing({ generation: 4, exits: [SELF, EXIT], role: 'standby', internet: 'offline', exit_id: EXIT, exit_codename: 'kaonridg' })));
    expect(sharingLine(standby.sharing, 'kaonridg')).toMatchObject({ tone: 'warn', text: expect.stringContaining('uses kaonridg') });
  });

  it('a 0.4.1 hub: no LAN mode, no sharing, mesh boxes locked and no exit chooser', () => {
    // Exactly what hub 0.4.1 serialises.
    const old = toNetwork({
      active_source: 'wifi_client',
      sources: [port('wifi_client', true, 'active', '"Office" at -58 dBm'), port('usb_phone', false, 'off', 'Not available in this release yet'), port('mesh_gateway', false, 'off', 'Not available in this release yet')],
      consumers: [port('hotspot', true, 'active', 'Kaonic', 0), port('usb_computer', false, 'off', 'Not available in this release yet', 0), port('mesh_peers', false, 'off', 'Not available in this release yet', 0)],
      lan: { address: '192.168.10.1', subnet: '192.168.10.0/24' },
    });
    expect(old.lan).toMatchObject({ mode: null, detail: null });
    // A custom network that is not served yet says why.
    const unserved = { ...wire(sharing()).lan, mode: 'custom' as const, detail: 'br0 has no network up yet.' };
    expect(toNetwork(wire(sharing(), { lan: unserved })).lan.detail).toBe('br0 has no network up yet.');
    expect(old.sharing).toBeNull();
    expect(internetStatus(old).health).toBe('working');
    const gateway = mesh(old);
    expect(gateway).toMatchObject({ locked: true, note: OLD_HUB });
    expect(cardDialog(gateway)).toBeNull();
    const peers = consumerCards(old).find((card) => card.id === 'mesh_peers')!;
    expect(peers).toMatchObject({ locked: true, note: OLD_HUB });
    expect(cardDialog(peers)).toBeNull();
  });

  it('marks only a working, current exit as good in the chooser', () => {
    const view = (node: Partial<WireSharingView['nodes'][number]>): WireSharingView => ({
      generation: 5,
      exits: [EXIT],
      opt_out: [],
      can_edit: true,
      nodes: [
        { id: SELF, codename: 'kaonself', generation: 5, role: 'user', internet: 'offline', applied: true, error: null, last_heard_ts: 1 },
        { id: EXIT, codename: 'kaonridg', generation: 5, role: 'exit', internet: 'online', applied: true, error: null, last_heard_ts: 1, ...node },
      ],
    });
    const peers = [{ id: EXIT, codename: 'kaonridg', tag: '', version: '0.5.0', online: true, list: 'whitelist', tunnelIp: null }] as never;
    const exitRow = (node: Partial<WireSharingView['nodes'][number]>) =>
      pickerNodes({ id: SELF, codename: 'kaonself', version: '0.5.0', internetFrom: null }, peers, toSharingView(view(node))).find((item) => item.id === EXIT)!.status;
    expect(exitRow({})).toEqual({ text: 'Exit node, has internet', tone: 'accent' });
    expect(exitRow({ role: 'standby', internet: 'offline' })?.tone).toBe('warn');
    expect(exitRow({ internet: 'unknown', role: 'standby' })?.text).toBe('Exit node, internet not checked yet');
    expect(exitRow({ error: 'unsupported', role: 'unknown', generation: null })?.tone).toBe('warn');
    expect(exitRow({ applied: false })?.text).toBe('Exit node, not applied yet');
    expect(exitRow({ generation: 3 })?.text).toBe('Exit node, on Gen 3 of 5');
  });
});

describe('risky switches', () => {
  it('asks before USB tethering and before changing the exit, in plain words', () => {
    expect(riskyChange({ kind: 'usb', role: 'upstream' }, 'kaonself')?.text).toMatch(/saved once tethering works.*a restart restores USB sharing/);
    expect(riskyChange({ kind: 'usb', role: 'client' }, 'kaonself')).toBeNull();
    expect(riskyChange({ kind: 'consumer', id: 'mesh_peers', enabled: true }, 'kaonself')?.text).toBe('Every node in the network will route its internet through kaonself.');
    // The switch adds an exit node after those listed: it says so rather than claim to replace them.
    expect(riskyChange({ kind: 'consumer', id: 'mesh_peers', enabled: true }, 'kaonself', [EXIT])?.text).toMatch(/while the exit nodes listed before it have no working internet/);
    expect(riskyChange({ kind: 'consumer', id: 'mesh_peers', enabled: false }, 'kaonself')).not.toBeNull();
    expect(riskyChange({ kind: 'source', id: 'wifi_client', enabled: false }, 'kaonself')).toBeNull();
  });

  it('explains a lost page during the USB switch, and the hub’s refusals as they are', () => {
    const lost = new ApiError('network', 'Cannot reach the device.');
    expect(toggleError(lost, { kind: 'usb', role: 'upstream' }, '192.168.10.1')).toMatch(/192\.168\.10\.1.*a restart restores USB sharing/);
    expect(toggleError(lost, { kind: 'source', id: 'wifi_client', enabled: true }, '192.168.10.1')).toBe('Cannot reach the device.');
    expect(exitError(new ApiError('conflict', 'stale', {}, 'stale_generation'))).toMatch(/exit nodes changed meanwhile/);
    expect(exitError(new ApiError('conflict', 'kaonold runs a hub too old to be the exit.', {}, 'exit_unsupported'))).toBe('kaonold runs a hub too old to be the exit.');
  });
});

describe('quick help', () => {
  it('has a line or two for every tile on the page, without addresses that differ per network', () => {
    const ids = [...Object.keys(SOURCE_LABELS), ...Object.keys(CONSUMER_LABELS)] as PortId[];
    expect(ids).toEqual(['wifi_client', 'usb_phone', 'usb_computer_internet', 'mesh_gateway', 'hotspot', 'usb_computer', 'mesh_peers']);
    for (const id of ids) {
      const help = labelFor(id).help;
      const sentences = help.split(/(?<=[.!?])\s+/).length;
      expect(sentences, id).toBeLessThanOrEqual(2);
      expect(help, id).not.toMatch(/\d+\.\d+\.\d+/);
    }
    expect(labelFor('usb_computer_internet').help).toMatch(/saved after the first DHCP lease/);
    expect(labelFor('usb_computer').help).toMatch(/USB tethering/);
    expect(HUB_HELP.help).not.toMatch(/\d+\.\d+\.\d+/);
  });
});
