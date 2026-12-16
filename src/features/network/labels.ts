import { Laptop, MonitorSmartphone, Router, Smartphone, Waypoints, Wifi, type LucideIcon } from 'lucide-react';
import type { ConsumerId, SourceId } from '@/api';

/* The one name of each port on the Network page, used wherever the port is named. */

export interface PortLabel {
  title: string;
  /** Inside a sentence, as in "Internet from Wi-Fi". */
  short: string;
  icon: LucideIcon;
  /** One line on what the port does. */
  help: string;
}

/** The USB port in its `upstream` role: a source, though hubs report it outside `sources`. */
export const USB_UPSTREAM = 'usb_computer_internet';

export type PortId = SourceId | typeof USB_UPSTREAM | ConsumerId;

export const SOURCE_LABELS: Record<SourceId | typeof USB_UPSTREAM, PortLabel> = {
  wifi_client: { title: 'Wi-Fi STA', short: 'Wi-Fi', icon: Wifi, help: 'Joins a Wi-Fi network and takes internet from it.' },
  usb_phone: { title: 'Phone over USB', short: 'phone over USB', icon: Smartphone, help: 'Takes internet from a phone tethered over USB.' },
  usb_computer_internet: {
    title: 'USB tethering',
    short: 'USB tethering',
    icon: MonitorSmartphone,
    help: 'Takes internet from a phone or computer tethered over USB. Replaces USB sharing on the port; saved after the first DHCP lease.',
  },
  mesh_gateway: { title: 'Mesh', short: 'mesh', icon: Waypoints, help: "Takes internet from the network's exit node over the radio." },
};

export const CONSUMER_LABELS: Record<ConsumerId, PortLabel> = {
  hotspot: { title: 'Wi-Fi AP', short: 'Wi-Fi AP', icon: Router, help: 'Access point for phones and laptops: they get the local network, the mesh and internet when there is some.' },
  usb_computer: {
    title: 'USB sharing',
    short: 'USB sharing',
    icon: Laptop,
    help: 'Gives the computer on the USB port the local network, the mesh and internet. The default role of the port; USB tethering replaces it.',
  },
  mesh_peers: { title: 'Exit node', short: 'exit node', icon: Waypoints, help: "Shares this device's internet with the network's nodes over the radio." },
};

/** The centre tile: the device the page runs on. */
export const HUB_HELP = {
  title: 'This device',
  help: 'The local network served to Wi-Fi AP and USB clients. Automatic suits most networks; set a custom one only to resolve a clash.',
};

export function labelFor(id: PortId): PortLabel {
  return id in SOURCE_LABELS ? SOURCE_LABELS[id as keyof typeof SOURCE_LABELS] : CONSUMER_LABELS[id as ConsumerId];
}
