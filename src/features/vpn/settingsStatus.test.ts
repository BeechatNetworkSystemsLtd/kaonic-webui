import { describe, expect, it } from 'vitest';
import type { NetworkSharingView, SharingNode } from '@/api';
import { settingsStatus } from './settingsStatus';

const node = (patch: Partial<SharingNode> = {}): SharingNode => ({
  id: 'ab'.repeat(16),
  codename: 'emunode1',
  generation: 11,
  role: 'user',
  internet: 'unknown',
  applied: true,
  error: null,
  lastHeardTs: 100,
  ...patch,
});
const view = (nodes: SharingNode[]): NetworkSharingView => ({ generation: 11, exits: [], optOut: [], canEdit: false, nodes });

describe('network settings per node', () => {
  it('checks nodes on the current generation and flags the ones behind', () => {
    expect(settingsStatus(node(), view([]))).toEqual({ text: 'Gen 11', upToDate: true, tone: 'ok' });
    expect(settingsStatus(node({ generation: 9 }), view([]))).toEqual({ text: 'Gen 9 · waiting', upToDate: false, tone: 'warn' });
    expect(settingsStatus(node({ applied: false }), view([]))).toEqual({ text: 'Gen 11 · waiting', upToDate: false, tone: 'warn' });
  });

  it('says why a node does not follow, in plain words', () => {
    expect(settingsStatus(node({ error: 'unsupported', generation: null }), view([])).text).toBe('hub too old');
    expect(settingsStatus(node({ error: 'vpn_off' }), view([])).text).toBe('VPN off');
    expect(settingsStatus(node({ error: 'failed' }), view([]))).toMatchObject({ text: 'failed to apply', tone: 'danger' });
    expect(settingsStatus(node({ error: 'no_route' }), view([])).text).toBe('no route');
  });

  it('shows a dash when never heard or when the hub does not report sharing', () => {
    expect(settingsStatus(node({ generation: null, lastHeardTs: null }), view([]))).toMatchObject({ text: '–', upToDate: false });
    expect(settingsStatus(undefined, view([]))).toMatchObject({ text: '–' });
    expect(settingsStatus(node(), null)).toMatchObject({ text: '–' });
  });
});
