import type { NetworkState } from '@/api';
import { errorMessage, isApiError } from '@/api';
import type { NetworkToggle } from '@/data/queries';

/* What the Network page says about a change: before a risky one, and when one fails. */

export const isUsbUpstream = (change: NetworkToggle | undefined) => change?.kind === 'usb' && change.role === 'upstream';

/** The USB port falls back to sharing on its own until tethering has worked once. */
export const USB_UNSAVED = 'The switch is saved once tethering works; until then a restart restores USB sharing.';

/** What a failed switch means. Losing the page while USB switches to tethering is expected, and recovers on its own. */
export function toggleError(error: unknown, change: NetworkToggle | undefined, setupAddress: string): string {
  if (isUsbUpstream(change) && isApiError(error) && (error.code === 'network' || error.code === 'unavailable') && error.reason !== 'usb_role_failed') {
    return `The connection dropped while the USB port switched. Over Wi-Fi or LAN this page stays reachable at ${setupAddress}. ${USB_UNSAVED}`;
  }
  return errorMessage(error);
}

export interface Risk {
  title: string;
  text: string;
  confirm: string;
}

/** A switch that can cut this page off, or changes the whole network, said before it is made. `name` names this node. */
export function riskyChange(change: NetworkToggle, name: string | null, exits: readonly string[] = []): Risk | null {
  if (isUsbUpstream(change)) {
    return {
      title: 'Take internet over USB?',
      text: `Turn on USB tethering on the phone or computer plugged in. If this page runs over USB, it may disconnect. ${USB_UNSAVED}`,
      confirm: 'Switch to USB tethering',
    };
  }
  if (change.kind === 'consumer' && change.id === 'mesh_peers') {
    const self = name ?? 'this device';
    // The switch adds this node to the exit nodes, after those already listed, or takes it off.
    if (!change.enabled) {
      return {
        title: 'Stop sharing internet?',
        text: `Nodes that take internet through ${self} lose it, unless another exit node has working internet.`,
        confirm: 'Stop sharing',
      };
    }
    return exits.length === 0
      ? {
          title: 'Make this device the exit node?',
          text: `Every node in the network will route its internet through ${self}.`,
          confirm: 'Make it the exit node',
        }
      : {
          title: 'Add this device as an exit node?',
          text: `Nodes will route their internet through ${self} while the exit nodes listed before it have no working internet.`,
          confirm: 'Add as an exit node',
        };
  }
  return null;
}

/** This node's part in sharing, in the hub's meaning of each role. `exit` names the exit node in use. */
export function sharingLine(sharing: NetworkState['sharing'], exit: string | null): { text: string; tone: 'neutral' | 'warn' } | null {
  switch (sharing?.role) {
    case 'exit':
      return { text: 'Exit node: shares its internet with the network', tone: 'neutral' };
    case 'standby':
      return { text: exit ? `Exit node without working internet: uses ${exit} meanwhile` : 'Exit node without working internet', tone: 'warn' };
    case 'user':
      return exit ? { text: `Internet through ${exit}`, tone: 'neutral' } : { text: 'No exit node with working internet in reach', tone: 'warn' };
    case 'own':
      return { text: 'Uses its own internet', tone: 'neutral' };
    default:
      return null;
  }
}
