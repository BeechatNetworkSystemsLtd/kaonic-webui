import { useCallback, useState } from 'react';
import { api, errorMessage, isApiError, type VpnPing } from '@/api';

/** Pings per click: a short series, about 4 s on a quiet link. */
export const PING_COUNT = 4;

export interface PingState {
  running: boolean;
  result: VpnPing | null;
  error: string | null;
}

export function formatMs(ms: number): string {
  return ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`;
}

/** "4/4 · 31 ms avg", or "0/4 lost" when nothing came back. */
export function pingText(result: VpnPing): string {
  if (result.received === 0 || result.avgMs === null) return `0/${result.sent} lost`;
  return `${result.received}/${result.sent} · ${formatMs(result.avgMs)} avg`;
}

/** A failed ping request in plain words. */
export function pingErrorText(error: unknown): string {
  if (isApiError(error)) {
    if (error.reason === 'not_on_mesh') return 'Not on the mesh VPN';
    if (error.code === 'rate_limited') return 'Another ping is running';
    if (error.reason === 'vpn_unavailable') return 'The VPN is not running';
    // The hub could not send the ping; its message carries system detail too long for the row.
    if (error.reason === 'ping_failed') return 'Ping failed';
    if (error.code === 'network') return 'The device did not answer';
  }
  return errorMessage(error);
}

/** Ping state per key (a node), one ping at a time as the hub allows. */
export function usePings() {
  const [pings, setPings] = useState<Record<string, PingState>>({});
  const run = useCallback(async (key: string, address: string) => {
    setPings((all) => ({ ...all, [key]: { running: true, result: all[key]?.result ?? null, error: null } }));
    try {
      const result = await api.vpn.ping(address, PING_COUNT);
      setPings((all) => ({ ...all, [key]: { running: false, result, error: null } }));
    } catch (error) {
      setPings((all) => ({ ...all, [key]: { running: false, result: null, error: pingErrorText(error) } }));
    }
  }, []);
  const running = Object.values(pings).some((ping) => ping.running);
  return { pings, running, run };
}
