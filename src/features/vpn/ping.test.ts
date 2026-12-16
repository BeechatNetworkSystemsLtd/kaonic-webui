import { describe, expect, it } from 'vitest';
import { ApiError, type VpnPing } from '@/api';
import { pingErrorText, pingText } from './ping';

const result = (rttsMs: Array<number | null>): VpnPing => {
  const got = rttsMs.filter((rtt): rtt is number => rtt !== null);
  const avg = got.length ? got.reduce((sum, rtt) => sum + rtt, 0) / got.length : null;
  return { ok: got.length > 0, sent: rttsMs.length, received: got.length, rttsMs, minMs: got.length ? Math.min(...got) : null, avgMs: avg, maxMs: got.length ? Math.max(...got) : null };
};

describe('ping text', () => {
  it('shows replies out of probes and the average', () => {
    expect(pingText(result([30.2, 31.4, 29.9, 32.5]))).toBe('4/4 · 31 ms avg');
    expect(pingText(result([1200, null, 1404, null]))).toBe('2/4 · 1302 ms avg');
    expect(pingText(result([0.4]))).toBe('1/1 · 0.4 ms avg');
    expect(pingText(result([null, null, null, null]))).toBe('0/4 lost');
  });

  it('puts failed requests in plain words', () => {
    expect(pingErrorText(new ApiError('validation_failed', '8.8.8.8 is not on the mesh VPN.', { address: 'x' }, 'not_on_mesh'))).toBe('Not on the mesh VPN');
    expect(pingErrorText(new ApiError('rate_limited', 'Another ping is running.', {}, 'rate_limited'))).toBe('Another ping is running');
    expect(pingErrorText(new ApiError('unavailable', 'The VPN is not running on this device.', {}, 'vpn_unavailable'))).toBe('The VPN is not running');
    expect(pingErrorText(new ApiError('unavailable', 'The ping could not be sent: ping: SO_BINDTODEVICE kaonic0: No such device', {}, 'ping_failed'))).toBe('Ping failed');
  });
});
