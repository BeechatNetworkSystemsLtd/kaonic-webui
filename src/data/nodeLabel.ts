import { useDevice, usePeers, useUiNodeLabel } from './queries';
import { shortHash, shortSerial } from '@/lib/format';

/** Names a node from its full id. */
export type NameNode = (id: string) => string;

/** Names nodes by short serial number, and by short id where the serial is not known. */
export function bySerial(nodes: ReadonlyArray<{ id: string; serial?: string | null }>): NameNode {
  const serials = new Map(nodes.map((node) => [node.id, shortSerial(node.serial)]));
  return (id) => serials.get(id) ?? shortHash(id);
}

/** Names nodes as chosen in System → Pages. For display only: requests and links take the full id. */
export function useNodeName(): NameNode {
  const chosen = useUiNodeLabel().data === 'serial';
  const device = useDevice().data;
  const peers = usePeers(chosen).data;
  if (!chosen) return shortHash;
  return bySerial([...(peers ?? []), ...(device ? [{ id: device.identityHash, serial: device.serial }] : [])]);
}
