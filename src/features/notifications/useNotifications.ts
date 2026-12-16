import { nodePagePath } from '@/app/pages';
import { useNetwork, usePeers, useServices } from '@/data/queries';
import { portViews } from '@/features/network/tiles';

export interface Notification {
  id: string;
  title: string;
  detail: string;
  /** The page where the user deals with it. */
  to: string;
  tone: 'accent' | 'warn' | 'danger';
}

/**
 * Things that need the operator's attention, worked out from the state the UI
 * already holds. When the hub gets its own notification feed, replace the body
 * of this hook; the header only depends on the returned list.
 */
export function useNotifications(): Notification[] {
  const peers = usePeers().data ?? [];
  const network = useNetwork().data;
  const services = useServices().data ?? [];

  const provisioning: Notification[] = peers
    .filter((peer) => peer.trust.provisioning?.state === 'failed')
    .map((peer) => ({ id: `provision:${peer.id}`, title: `Could not set up ${peer.codename}`, detail: peer.trust.provisioning!.detail, to: nodePagePath(peer.id), tone: 'danger' }));

  const joining: Notification[] = peers
    .filter((peer) => peer.online && peer.list === 'none' && peer.trust.network === 'unprovisioned' && peer.trust.provisioning === null)
    .map((peer) => ({ id: `join:${peer.id}`, title: `${peer.codename} waits to join`, detail: 'Whitelist it to set it up.', to: nodePagePath(peer.id), tone: 'accent' }));

  // The ports the Network page draws as needing attention, in its words.
  const ports: Notification[] = (network ? portViews(network) : [])
    .filter(({ view }) => view.state === 'warn')
    .map(({ card, view }) => ({ id: `port:${card.id}`, title: `${view.title}: ${view.word.toLowerCase()}`, detail: view.reason, to: '/network', tone: 'warn' }));

  const failed: Notification[] = services
    .filter((service) => service.state === 'failed')
    .map((service) => ({ id: `service:${service.unit}`, title: `${service.name} has failed`, detail: service.unit, to: '/system', tone: 'danger' }));

  return [...failed, ...provisioning, ...joining, ...ports];
}
