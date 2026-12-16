import { formatIpv4, parseCidr } from '@/api/clientLan';

/* How an upstream network mapped into the mesh is shown: the mesh keeps each device's host part. */

/** The mapped network as people read it: "10.79.63.x" for a /24, the CIDR otherwise. */
export function meshName(mapped: string): string {
  const cidr = parseCidr(mapped);
  if (!cidr || cidr.prefix !== 24) return mapped;
  return `${formatIpv4(cidr.start).split('.').slice(0, 3).join('.')}.x`;
}
