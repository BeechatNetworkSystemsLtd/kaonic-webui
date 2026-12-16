import { describe, expect, it } from 'vitest';
import { toVpn } from './convert';
import type { WireVpnState } from './wire';

describe('vpn sharing on the wire', () => {
  const wire: WireVpnState = {
    enabled: true,
    status: 'running',
    network: '10.77.0.0/16',
    counters: { tx_packets: 0, tx_bytes: 0, tx_bps: 0, rx_packets: 0, rx_bytes: 0, rx_bps: 0, dropped: 0 },
    peers: [],
    routes: { advertised: ['10.78.12.0/24'], local_mappings: [{ subnet: '192.168.10.0/24', mapped_subnet: '10.78.12.0/24', interface: 'br0' }], remote: [] },
    uplink: { enabled: true, active: false, peer_id: null, routes: [], default_route: true, detail: 'No gateway heard yet.', gateways: [{ peer_id: 'a'.repeat(32), codename: 'emunode2', routes: ['0.0.0.0/0'] }] },
    gateway: { enabled: false, active: false, egress_interface: null, routes: [], available_interfaces: ['wlan0', 'usb0'], detail: null },
    settings: { share_lans: true, lan_interfaces: ['br0', 'usb0'], map_lans: true, mapping_pool: '10.78.0.0/16', lan_router: 'auto', dns_servers: ['1.1.1.1'], advertise: [] },
  };

  it('reads the sharing state', () => {
    const state = toVpn(wire);
    expect(state.routes.localMappings).toEqual([{ subnet: '192.168.10.0/24', mappedSubnet: '10.78.12.0/24', interface: 'br0' }]);
    expect(state.uplink.gateways[0]).toEqual({ peerId: 'a'.repeat(32), codename: 'emunode2', routes: ['0.0.0.0/0'] });
    expect(state.uplink.detail).toBe('No gateway heard yet.');
    expect(state.gateway.availableInterfaces).toEqual(['wlan0', 'usb0']);
    expect(state.settings?.lanRouter).toBe('auto');
  });

  it('copes with a hub that reports no sharing', () => {
    const state = toVpn({ ...wire, uplink: undefined, gateway: undefined, settings: undefined });
    expect(state.settings).toBeNull();
    expect(state.uplink.enabled).toBe(false);
    expect(state.gateway.availableInterfaces).toEqual([]);
  });
});
