import { describe, expect, it } from 'vitest';
import { checkClientLan, DEFAULT_MESH_NETWORKS, formatIpv4, hostCount, parseIpv4, prefixToMask, subnetOf } from './clientLan';

describe('client network', () => {
  it('shows a prefix as a mask', () => {
    expect(prefixToMask(24)).toBe('255.255.255.0');
    expect(prefixToMask(16)).toBe('255.255.0.0');
    expect(prefixToMask(30)).toBe('255.255.255.252');
    expect(prefixToMask(20)).toBe('255.255.240.0');
    expect(hostCount(24)).toBe(254);
    expect(hostCount(30)).toBe(2);
  });

  it('reads and writes addresses', () => {
    expect(parseIpv4(' 192.168.50.1 ')).toBe(0xc0a83201);
    expect(formatIpv4(0xc0a83201)).toBe('192.168.50.1');
    for (const bad of ['192.168.50', '192.168.50.256', '1.2.3.4.5', 'a.b.c.d', '']) expect(parseIpv4(bad)).toBeNull();
    expect(subnetOf(parseIpv4('172.20.3.254')!, 16)).toBe('172.20.0.0/16');
  });

  it('accepts a usable network', () => {
    expect(checkClientLan('192.168.50.1', 24)).toBeNull();
    expect(checkClientLan('172.20.3.254', 16)).toBeNull();
    expect(checkClientLan('192.168.50.2', 30)).toBeNull();
  });

  it('refuses what the hub refuses, with its codes', () => {
    const code = (address: string, prefix: number) => checkClientLan(address, prefix, DEFAULT_MESH_NETWORKS)?.code;
    expect(code('192.168.50', 24)).toBe('lan_address');
    expect(code('192.168.50.1', 15)).toBe('lan_prefix');
    expect(code('192.168.50.1', 31)).toBe('lan_prefix');
    expect(code('192.168.50.0', 24)).toBe('lan_network_address');
    expect(code('192.168.50.255', 24)).toBe('lan_broadcast_address');
    expect(code('127.0.0.1', 24)).toBe('lan_reserved');
    expect(code('169.254.3.1', 24)).toBe('lan_reserved');
    expect(code('224.0.1.1', 24)).toBe('lan_reserved');
    expect(code('10.77.5.1', 24)).toBe('lan_tunnel_overlap');
    expect(code('10.78.5.1', 24)).toBe('lan_pool_overlap');
    // The expose pool, where networks behind upstreams are mapped, is refused the same way.
    expect(code('10.79.5.1', 24)).toBe('lan_pool_overlap');
    expect(code('10.79.0.1', 16)).toBe('lan_pool_overlap');
    expect(code('10.79.255.253', 30)).toBe('lan_pool_overlap');
    expect(code('10.80.0.1', 16)).toBeUndefined();
    expect(checkClientLan('10.79.5.1', 24, DEFAULT_MESH_NETWORKS)?.message).toMatch(/10\.79\.0\.0\/16/);
    expect(code('192.168.10.1', 24)).toBe('lan_setup_overlap');
    expect(code('192.168.0.1', 16)).toBe('lan_setup_overlap');
    expect(checkClientLan('192.168.50.1', 8)?.field).toBe('prefix');
    expect(checkClientLan('10.78.5.1', 24), 'the pool is set per deployment').toBeNull();
    expect(checkClientLan('10.79.5.1', 24), 'the expose pool is set per deployment').toBeNull();
    expect(checkClientLan('192.168.10.1', 24)?.message).toMatch(/setup network/);
  });
});
