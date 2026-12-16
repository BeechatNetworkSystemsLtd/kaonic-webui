import { describe, expect, it } from 'vitest';
import type { NodeList, NodeNetwork } from '@/api';
import { shieldLook } from './NodeShield';

const peer = (network: NodeNetwork, list: NodeList = 'none', isAdmin = false) => ({ list, trust: { network, isAdmin } }) as Parameters<typeof shieldLook>[0];

describe('node shield', () => {
  it('says the standing that matters most', () => {
    expect(shieldLook(peer('ours', 'blacklist', true)).label).toBe('Blocked');
    expect(shieldLook(peer('ours', 'whitelist', true)).label).toBe('Kaonic Admin');
    expect(shieldLook(peer('ours', 'whitelist')).label).toBe('Certified by the Kaonic Admin, whitelisted');
    expect(shieldLook(peer('ours')).label).toBe('Certified by the Kaonic Admin, not whitelisted');
    expect(shieldLook(peer('other')).label).toBe('Belongs to another network');
    expect(shieldLook(peer('unprovisioned')).label).toBe('Waiting to join');
    expect(shieldLook(peer('unknown')).label).toBe('Not verified yet');
  });

  it('gives each standing its own icon and a short word, so colour is not the only cue', () => {
    const looks = [peer('ours', 'blacklist'), peer('ours', 'whitelist', true), peer('ours', 'whitelist'), peer('ours'), peer('other'), peer('unprovisioned'), peer('unknown')].map(shieldLook);
    expect(new Set(looks.map((look) => look.Icon)).size).toBe(looks.length);
    expect(looks.map((look) => look.short)).toEqual(['Blocked', 'Admin', 'Trusted', 'Not whitelisted', 'Other network', 'Joining', 'Not verified']);
  });
});
