/**
 * The checks the hub makes on a custom client network, so the dialog can warn while typing and
 * the mock answers like the hub. The hub also refuses networks on its other interfaces, which
 * only it can see.
 */

/** Every node has this address on its LAN, for setup. */
export const SETUP_ADDRESS = '192.168.10.1';
export const SETUP_NETWORK = '192.168.10.0/24';
/**
 * The usual tunnel network, the pool nodes pick their automatic networks from, and the pool
 * the networks behind Wi-Fi and USB tethering are mapped into.
 */
export const DEFAULT_MESH_NETWORKS: MeshNetworks = { tunnel: '10.77.0.0/16', pool: '10.78.0.0/16', expose: '10.79.0.0/16' };
export const PREFIX_MIN = 16;
export const PREFIX_MAX = 30;

export interface MeshNetworks {
  tunnel: string;
  pool: string;
  expose: string;
}

export interface LanRefusal {
  /** The hub's code, e.g. `lan_setup_overlap`. */
  code: string;
  field: 'address' | 'prefix';
  message: string;
}

/** An IPv4 address as a number, or null if it is not one. */
export function parseIpv4(text: string): number | null {
  const parts = text.trim().split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return null;
  return parts.reduce((value, part) => value * 256 + Number(part), 0);
}

export function formatIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');
}

/** The mask for a prefix length: /24 is 255.255.255.0. */
export function prefixToMask(prefix: number): string {
  return formatIpv4(2 ** 32 - 2 ** (32 - prefix));
}

/** Addresses devices can use on a network of this prefix (without the network and broadcast addresses). */
export function hostCount(prefix: number): number {
  return Math.max(2 ** (32 - prefix) - 2, 0);
}

const network = (address: number, prefix: number) => address - (address % 2 ** (32 - prefix));

/** The network `address` is on, like 192.168.50.0/24. */
export function subnetOf(address: number, prefix: number): string {
  return `${formatIpv4(network(address, prefix))}/${prefix}`;
}

export interface Cidr {
  /** The network address, as a number. */
  start: number;
  prefix: number;
  /** Addresses in it. */
  size: number;
}

/** A network like 192.168.50.0/24, or null if it is not one. Host bits in the address are dropped. */
export function parseCidr(text: string): Cidr | null {
  const [addressText, prefixText, ...rest] = text.split('/');
  const address = parseIpv4(addressText ?? '');
  const prefix = Number(prefixText);
  if (address === null || rest.length > 0 || !/^\d{1,2}$/.test(prefixText ?? '') || prefix > 32) return null;
  return { start: network(address, prefix), prefix, size: 2 ** (32 - prefix) };
}

type Range = Pick<Cidr, 'start' | 'size'>;

/** Whether two ranges share any address; a missing one shares none. */
function overlaps(a: Range | null, b: Range | null): boolean {
  return a !== null && b !== null && a.start < b.start + b.size && b.start < a.start + a.size;
}

/** Whether two networks like 192.168.50.0/24 share any address. */
export const networksOverlap = (a: string, b: string): boolean => overlaps(parseCidr(a), parseCidr(b));

/**
 * Why the hub would refuse this network, or null. The tunnel network and the pools are set per
 * deployment: without `meshNetworks` they are not checked.
 */
export function checkClientLan(addressText: string, prefix: number, meshNetworks?: MeshNetworks): LanRefusal | null {
  const address = parseIpv4(addressText);
  if (address === null) return { code: 'lan_address', field: 'address', message: "Enter this device's address on the network (the gateway), like 192.168.50.1." };
  if (!Number.isInteger(prefix) || prefix < PREFIX_MIN || prefix > PREFIX_MAX) return { code: 'lan_prefix', field: 'prefix', message: `Use a mask from /${PREFIX_MIN} to /${PREFIX_MAX}.` };
  const first = Math.floor(address / 2 ** 24);
  const second = Math.floor(address / 2 ** 16) % 256;
  const text = formatIpv4(address);
  const reserved =
    first === 0 ? 'is not a usable address' : first === 127 ? 'is a loopback address' : first === 169 && second === 254 ? 'is a link-local address' : first >= 224 && first <= 239 ? 'is a multicast address' : first >= 240 ? 'is a reserved address' : null;
  if (reserved) return { code: 'lan_reserved', field: 'address', message: `${text} ${reserved}.` };
  const start = network(address, prefix);
  const size = 2 ** (32 - prefix);
  const subnet = subnetOf(address, prefix);
  const host = formatIpv4(start + 1);
  if (address === start) return { code: 'lan_network_address', field: 'address', message: `${text} is the network address of ${subnet}: use a host address such as ${host}.` };
  if (address === start + size - 1) return { code: 'lan_broadcast_address', field: 'address', message: `${text} is the broadcast address of ${subnet}: use a host address such as ${host}.` };
  const mine = { start, size };
  const { tunnel, pool, expose } = meshNetworks ?? { tunnel: null, pool: null, expose: null };
  if (tunnel && overlaps(mine, parseCidr(tunnel))) return { code: 'lan_tunnel_overlap', field: 'address', message: `${subnet} overlaps the mesh VPN's tunnel network ${tunnel}.` };
  if (pool && overlaps(mine, parseCidr(pool))) return { code: 'lan_pool_overlap', field: 'address', message: `${subnet} overlaps ${pool}, where nodes pick their automatic networks: choose Automatic, or a network outside it.` };
  if (expose && overlaps(mine, parseCidr(expose))) {
    return { code: 'lan_pool_overlap', field: 'address', message: `${subnet} overlaps ${expose}, where the mesh reaches the nodes' upstream networks: choose a network outside it.` };
  }
  if (overlaps(mine, parseCidr(SETUP_NETWORK))) {
    return { code: 'lan_setup_overlap', field: 'address', message: `${subnet} overlaps the setup network ${SETUP_NETWORK}, which every node has, so the mesh cannot route it. Choose another network.` };
  }
  return null;
}
