import type { NetworkSharingView, SharingNode } from '@/api';

export interface SettingsStatus {
  text: string;
  /** Runs the current generation: shown with a check mark. */
  upToDate: boolean;
  tone: 'ok' | 'warn' | 'danger' | 'muted';
}

const FAULTS: Record<string, { text: string; tone: SettingsStatus['tone'] }> = {
  unsupported: { text: 'hub too old', tone: 'warn' },
  vpn_off: { text: 'VPN off', tone: 'warn' },
  failed: { text: 'failed to apply', tone: 'danger' },
};

/** Which network-settings generation a node runs, against the one this device holds. */
export function settingsStatus(node: SharingNode | undefined, view: NetworkSharingView | null): SettingsStatus {
  if (!view || !node) return { text: '–', upToDate: false, tone: 'muted' };
  if (node.error) return { upToDate: false, ...(FAULTS[node.error] ?? { text: node.error.replace(/_/g, ' '), tone: 'danger' }) };
  if (node.generation === null) return { text: '–', upToDate: false, tone: 'muted' };
  if (node.generation === view.generation && node.applied) return { text: `Gen ${node.generation}`, upToDate: true, tone: 'ok' };
  return { text: `Gen ${node.generation} · waiting`, upToDate: false, tone: 'warn' };
}
