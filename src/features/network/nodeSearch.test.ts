import { describe, expect, it } from 'vitest';
import type { NetworkSharingView, Peer, SharingNode } from '@/api';
import { addRecent, highlight, loadRecents, matchNode, moveActive, nodeStatus, pickerNodes, pickerRows, saveRecents, type PickerNode } from './nodeSearch';

const node = (id: string, codename: string, extra: Partial<PickerNode> = {}): PickerNode => ({
  id,
  serial: '',
  codename,
  tag: '',
  version: '0.4.1',
  tunnelIp: null,
  self: false,
  online: true,
  exit: false,
  internet: false,
  status: null,
  ...extra,
});

const SELF = node('00aa11bb22cc33dd44ee55ff66778899', 'kaonself', { self: true });
const RIDGE = node('5f1c9a0be27d4c318a66d0f4b9e3a172', 'kaon6v72', { tag: 'Ridge relay', tunnelIp: '10.20.31.7', version: '0.4.2', exit: true, internet: true });
const VEHICLE = node('c20e77b4915a4f0d93b1e8a6d5f40c2b', 'kaon3mxa', { tag: 'Vehicle 2', tunnelIp: '10.20.112.40' });
const DEPOT = node('d3e40b92a6f14c85b3190a7c5e2f8d00', 'kaondepo', { tag: 'Depot', internet: true });
const BASE = node('e7d40b92a6f14c85b3190a7c5e2f8d61', 'kaon1pw9', { tag: 'Base camp', online: false, version: '0.3.9' });
const NODES = [BASE, VEHICLE, SELF, DEPOT, RIDGE];

const names = (rows: ReturnType<typeof pickerRows>) => rows.map((row) => row.node.codename);

describe('exit chooser: filtering and order', () => {
  it('lists the exit first, then nodes with internet, nodes in range, and the rest', () => {
    expect(names(pickerRows(NODES, '', []))).toEqual(['kaon6v72', 'kaondepo', 'kaon3mxa', 'kaonself', 'kaon1pw9']);
  });

  it('puts recent picks right after the exit while the query is empty, newest first', () => {
    const rows = pickerRows(NODES, '', [BASE.id, VEHICLE.id, RIDGE.id, 'gone-node']);
    expect(names(rows)).toEqual(['kaon6v72', 'kaon1pw9', 'kaon3mxa', 'kaondepo', 'kaonself']);
    expect(rows.map((row) => row.group)).toEqual(['exit', 'recent', 'recent', 'internet', 'online']);
  });

  it('matches codename, tag, identity prefix, tunnel IP and version', () => {
    expect(names(pickerRows(NODES, 'ridge', []))).toEqual(['kaon6v72']);
    expect(names(pickerRows(NODES, '5f1c', []))).toEqual(['kaon6v72']);
    expect(names(pickerRows(NODES, '10.20.112', []))).toEqual(['kaon3mxa']);
    expect(names(pickerRows(NODES, '0.3.9', []))).toEqual(['kaon1pw9']);
    expect(names(pickerRows([VEHICLE, { ...DEPOT, serial: '20263204-LE7I7STVTAOZUMOR' }], 'le7i7s', []))).toEqual(['kaondepo']);
    // An identity matches by its start only.
    expect(pickerRows(NODES, 'a172', [])).toEqual([]);
  });

  it('takes skipped letters in names, and every word must match', () => {
    expect(names(pickerRows(NODES, 'vhcl', []))).toEqual(['kaon3mxa']);
    expect(names(pickerRows(NODES, 'kaon 10.20', []))).toEqual(['kaon6v72', 'kaon3mxa']);
    expect(pickerRows(NODES, 'kaon nothing', [])).toEqual([]);
  });

  it('keeps the group order when filtering, best match first within a group', () => {
    const camp = node('ffff0000ffff0000ffff0000ffff0000', 'kaoncamp');
    // A codename that starts with the word beats a tag that contains it.
    expect(names(pickerRows([BASE, camp, { ...VEHICLE, tag: 'Old camp' }], 'camp', []))).toEqual(['kaoncamp', 'kaon3mxa', 'kaon1pw9']);
  });

  it('marks where each field matched', () => {
    const match = matchNode(RIDGE, 'rid 5f1')!;
    expect(match.hits.tag).toEqual([0, 1, 2]);
    expect(match.hits.id).toEqual([0, 1, 2]);
    expect(highlight('Ridge relay', match.hits.tag)).toEqual([
      { text: 'Rid', hit: true },
      { text: 'ge relay', hit: false },
    ]);
    expect(highlight('abc')).toEqual([{ text: 'abc', hit: false }]);
  });
});

describe('exit chooser: keyboard', () => {
  it('moves down and up with wrap-around, jumps with Home and End', () => {
    expect(moveActive(-1, 3, 'ArrowDown')).toBe(0);
    expect(moveActive(2, 3, 'ArrowDown')).toBe(0);
    expect(moveActive(0, 3, 'ArrowUp')).toBe(2);
    expect(moveActive(-1, 3, 'ArrowUp')).toBe(2);
    expect(moveActive(1, 3, 'Home')).toBe(0);
    expect(moveActive(1, 3, 'End')).toBe(2);
    expect(moveActive(1, 3, 'a')).toBeNull();
    expect(moveActive(0, 0, 'ArrowDown')).toBe(-1);
  });
});

describe('exit chooser: recent picks', () => {
  it('keeps the last few, newest first, without repeats', () => {
    expect(addRecent(['b', 'a'], 'a')).toEqual(['a', 'b']);
    expect(addRecent(['1', '2', '3', '4', '5'], '6')).toEqual(['6', '1', '2', '3', '4']);
  });

  it('survives a reload, and ignores what it cannot read', () => {
    const data = new Map<string, string>();
    const store = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
    saveRecents(['x', 'y'], store);
    expect(loadRecents(store)).toEqual(['x', 'y']);
    data.set('kaonic-network-recent', '{not json');
    expect(loadRecents(store)).toEqual([]);
    expect(loadRecents(null)).toEqual([]);
  });
});

describe('exit chooser: what each node does', () => {
  const heard = (role: SharingNode['role'], extra: Partial<SharingNode> = {}): SharingNode => ({
    id: 'a',
    codename: '',
    generation: 3,
    role,
    internet: 'offline',
    applied: true,
    error: null,
    lastHeardTs: 1,
    ...extra,
  });
  const text = (input: Parameters<typeof nodeStatus>[0]) => nodeStatus(input)?.text ?? null;

  it('says what a node does, the way a Wi-Fi list says signal and security', () => {
    expect(text({ online: true, exitRank: 0, heard: heard('exit', { internet: 'online' }) })).toBe('Exit node, has internet');
    expect(text({ online: true, exitRank: 0, heard: heard('exit'), internetFrom: 'Wi-Fi' })).toBe('Exit node, internet from Wi-Fi');
    expect(text({ online: true, exitRank: 0, heard: heard('exit') })).toBe('Exit node, no internet');
    // A listed exit without working internet is `standby` on the hub: never shown as good.
    expect(text({ online: true, exitRank: 0, heard: heard('standby', { internet: 'online' }) })).toBe('Exit node, no working internet');
    expect(text({ online: true, exitRank: 1, heard: heard('standby') })).toBe('Fallback exit node, no internet');
    expect(text({ online: true, exitRank: 0, heard: heard('exit', { internet: 'needs_sign_in' }) })).toBe('Exit node, internet needs a sign-in page');
    expect(text({ online: true, exitRank: 0, heard: heard('exit', { internet: 'unknown' }) })).toBe('Exit node, internet not checked yet');
    expect(nodeStatus({ online: false, exitRank: 0, heard: heard('exit', { internet: 'online' }) })).toEqual({ text: 'Exit node, out of range', tone: 'warn' });
    expect(nodeStatus({ online: true, exitRank: 0, heard: heard('unknown', { error: 'unsupported', generation: null }) })).toEqual({ text: 'Exit node, needs a hub update', tone: 'warn' });
    // Settings not in force yet: the generation lag, or held but not applied.
    expect(text({ online: true, exitRank: 0, heard: heard('exit', { internet: 'online', generation: 2 }), generation: 3 })).toBe('Exit node, on Gen 2 of 3');
    expect(text({ online: true, exitRank: 0, heard: heard('exit', { internet: 'online', applied: false }), generation: 3 })).toBe('Exit node, not applied yet');
    expect(text({ online: true, exitRank: -1, heard: heard('user', { generation: 1 }), generation: 3 })).toBe('On Gen 1 of 3');
    expect(nodeStatus({ online: true, exitRank: 0, heard: heard('exit', { internet: 'online' }), generation: 3 })?.tone).toBe('accent');
    expect(text({ online: true, exitRank: -1, heard: heard('own', { internet: 'online' }) })).toBe('Has internet');
    expect(text({ online: true, exitRank: -1, heard: heard('user') })).toBe('Uses mesh');
    expect(text({ online: false, exitRank: -1, heard: heard('user') })).toBe('Out of range');
    expect(text({ online: true, exitRank: -1, heard: heard('own', { internet: 'needs_sign_in' }) })).toBe('Internet needs a sign-in page');
    expect(text({ online: true, exitRank: -1, heard: heard('unknown', { generation: null }) })).toBe('Not heard yet');
    expect(text({ online: true, exitRank: -1, heard: heard('none', { error: 'vpn_off' }) })).toBe('VPN off');
    // A hub too old for network settings, wherever it is.
    expect(text({ online: false, exitRank: -1, heard: heard('unknown', { error: 'unsupported' }) })).toBe('Needs a hub update');
    // No sharing view at all (an older admin hub): nothing rather than a guess.
    expect(text({ online: true, exitRank: -1, heard: undefined })).toBeNull();
  });

  it('lists this device, whitelisted nodes and nodes the sharing view knows, not strangers', () => {
    const peer = (id: string, list: Peer['list'], online = true) => ({ id, codename: `kaon${id}`, tag: '', version: '0.4.1', online, list, tunnelIp: null }) as unknown as Peer;
    const sharing: NetworkSharingView = {
      generation: 3,
      exits: ['w1'],
      optOut: [],
      canEdit: true,
      nodes: [heard('user', { id: 'self' }), heard('exit', { id: 'w1', internet: 'online' }), heard('user', { id: 'gone', codename: 'kaongone' })],
    };
    const nodes = pickerNodes({ id: 'self', codename: 'kaonself', version: '0.4.1', internetFrom: null }, [peer('w1', 'whitelist'), peer('w2', 'whitelist'), peer('s1', 'none')], sharing);
    expect(nodes.map((item) => [item.id, item.exit, item.internet, item.status?.text ?? null])).toEqual([
      ['self', false, false, 'Uses mesh'],
      ['w1', true, true, 'Exit node, has internet'],
      ['w2', false, false, null],
      ['gone', false, false, 'Out of range'],
    ]);
  });
});
