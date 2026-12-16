import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ApiError, type SpeedTestJob, type SpeedTestPhase } from '@/api';
import { SpeedTestBody } from './SpeedTest';
import { announcement, areaPaths, blockedReason, DEFAULT_INPUT, gaugeArc, gaugeFraction, gaugePoint, GAUGE_TICKS, radioText, secondsLeft, sparkline, speedParts, stageOf, startErrorText, summaryOf, tickLabel, type Stage } from './speedTestView';

const phase: SpeedTestPhase = {
  direction: 'download',
  durationS: 10,
  bytes: 102_500,
  steadyKbps: 91.2,
  avgKbps: 82,
  peakKbps: 96.4,
  samplesKbps: [61, 80, 96.4, 90],
  lossPct: 1.5,
  jitterMs: 22.4,
  outOfOrder: 0,
  packetsSent: 137,
  packetsReceived: 135,
  retransmits: null,
  rttMs: 460,
  rttMaxMs: 720,
  rateKbps: 88,
};

function job(overrides: Partial<SpeedTestJob> = {}): SpeedTestJob {
  return {
    id: 'j1',
    nodeId: 'n1',
    state: 'running',
    progress: 0.4,
    detail: 'Download 4 of 10 s',
    result: { mode: 'udp', nodeId: 'n1', durationS: 10, rttIdleMs: 310, radio: { modulation: 'OFDM MCS6, option 1', phyKbps: 2400 }, phases: [phase], stopped: null, stoppedText: null },
    error: null,
    createdTs: 0,
    ...overrides,
  };
}

const noop = () => {};
const render = (stage: Stage, startError: unknown = null) =>
  renderToStaticMarkup(createElement(SpeedTestBody, { stage, input: DEFAULT_INPUT, onInput: noop, startError, cancelling: false, onStart: noop, onCancel: noop, onAgain: noop, onClose: noop }));

describe('the speed test popup', () => {
  it('starts with the choices and a round go button, both ways by default', () => {
    const html = render({ kind: 'form' });
    expect(html).toContain('Type');
    for (const text of ['UDP', 'TCP', 'Radio', 'Download', 'Upload', 'Both', '5 s', '10 s', '20 s', '>GO<', 'aria-label="Start the speed test"', 'each way']) expect(html).toContain(text);
    expect(html).toContain('sped up until some get lost');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Both</);
    expect(render({ kind: 'starting' })).toContain('Asking the node');
  });

  it('says plainly why a test could not start', () => {
    const html = render({ kind: 'form' }, new ApiError('conflict', 'This node needs a hub update before it can run speed tests.', {}, 'peer_too_old'));
    expect(html).toContain('older hub without speed tests');
    expect(startErrorText(new ApiError('conflict', 'A speed test is already running on that node. Wait for it to finish.', {}, 'test_busy'))).toContain('already running');
    expect(startErrorText(new ApiError('unavailable', 'The mesh VPN is not running, so TCP and UDP cannot be tested. Try the radio test.', {}, 'vpn_unavailable'))).toContain('radio test');
    expect(startErrorText(new ApiError('forbidden', 'This needs an admin.', {}, 'forbidden'))).toBe('Only admins can run speed tests: they use airtime.');
    expect(startErrorText(new ApiError('forbidden', 'x', {}, 'not_admin_device'))).toContain('Kaonic Admin');
  });

  it('shows the gauge with the live speed, the chart, what is left and a cancel button while running', () => {
    const html = render(stageOf(false, job()));
    expect(html).toContain('>90.0<');
    expect(html).toContain('kbit/s');
    for (const tick of ['>50<', '>250<', '>1M<', '>5M<']) expect(html).toContain(tick);
    // Both ways by default: 40 % of 20 s gone.
    expect(html).toContain('Download 4 of 10 s, 12 s left');
    expect(html).toContain('var(--series-rx)');
    expect(html).toContain('Cancel');
    expect(html, 'nothing announced yet').toContain('role="status"></p>');
  });

  it('shows the result: the steady speed big, then ping, jitter and loss, and announces it', () => {
    const html = render(stageOf(false, job({ state: 'done', progress: 1 })));
    expect(html).toContain('>91.2<');
    expect(html).toContain('Max sustained');
    for (const text of ['Ping', '310 ms', '460 ms', '22.4 ms', '1.5 %', 'Average', '82.0 kbit/s', '96.4 kbit/s', 'OFDM MCS6, option 1, about 2.40 Mbit/s PHY', 'Run again']) expect(html).toContain(text);
    expect(html).toContain('Speed test ended. Download 91.2 kbit/s, round trip 460 ms, 1.5 % lost.');
    expect(html).not.toContain('Cancel');
  });

  it('a stopped test says why and keeps what it measured', () => {
    const stopped = job({ state: 'failed', error: { reason: 'test_stopped', message: 'Stopped: someone started talking on push-to-talk.' } });
    const html = render(stageOf(false, stopped));
    expect(html).toContain('someone started talking');
    expect(html).toContain('>91.2<');
    expect(render(stageOf(false, job({ state: 'cancelled', result: null, error: { reason: 'cancelled', message: 'Cancelled.' } })))).toContain('Nothing was measured');
  });
});

describe('speed test helpers', () => {
  it('formats speeds for the big number', () => {
    expect(speedParts(8.25)).toEqual({ value: '8.3', unit: 'kbit/s' });
    expect(speedParts(150.4)).toEqual({ value: '150', unit: 'kbit/s' });
    expect(speedParts(1520)).toEqual({ value: '1.52', unit: 'Mbit/s' });
  });

  it('counts the seconds left over both directions', () => {
    expect(secondsLeft(job({ progress: 0.25 }), { ...DEFAULT_INPUT, direction: 'both', durationS: 10 })).toBe(15);
    expect(secondsLeft(job({ progress: 1 }), DEFAULT_INPUT)).toBe(0);
  });

  it('keeps the button for admins and nodes in range', () => {
    expect(blockedReason('admin', true)).toBeNull();
    expect(blockedReason('viewer', true)).toContain('Only admins');
    expect(blockedReason('admin', false)).toContain('out of range');
  });

  it('draws the sparkline from the largest sample down', () => {
    expect(sparkline([], 100, 10)).toBe('');
    expect(sparkline([0, 50, 100], 100, 10)).toBe('0,10 50,5 100,0');
    expect(areaPaths([0, 50, 100], 100, 10)).toEqual({ line: 'M 0,10 L 50,5 L 100,0', area: 'M 0,10 L 50,5 L 100,0 L 100,10 L 0,10 Z' });
    expect(areaPaths([5], 100, 10)).toEqual({ line: '', area: '' });
  });

  it('spaces the gauge marks evenly, straight between them, and holds at the ends', () => {
    const step = 1 / (GAUGE_TICKS.length - 1);
    expect(gaugeFraction(0)).toBe(0);
    expect(gaugeFraction(-5)).toBe(0);
    expect(gaugeFraction(Number.NaN)).toBe(0);
    expect(gaugeFraction(50)).toBeCloseTo(step);
    expect(gaugeFraction(75)).toBeCloseTo(step * 1.5);
    expect(gaugeFraction(1000)).toBeCloseTo(step * 5);
    expect(gaugeFraction(1400)).toBeCloseTo(step * 5.4);
    expect(gaugeFraction(5000)).toBe(1);
    expect(gaugeFraction(80_000)).toBe(1);
    // Never backwards as the speed grows.
    const fractions = [0, 10, 60, 120, 300, 700, 1500, 3000, 4999].map(gaugeFraction);
    expect([...fractions].sort((a, b) => a - b)).toEqual(fractions);
    expect(GAUGE_TICKS.map(tickLabel)).toEqual(['0', '50', '100', '250', '500', '1M', '2M', '5M']);
  });

  it('sweeps the dial from lower left over the top to lower right', () => {
    expect(gaugePoint(0, 100)).toEqual({ x: -86.6, y: 50 });
    expect(gaugePoint(0.5, 100)).toEqual({ x: 0, y: -100 });
    expect(gaugePoint(1, 100)).toEqual({ x: 86.6, y: 50 });
    expect(gaugePoint(2, 100)).toEqual(gaugePoint(1, 100));
    expect(gaugeArc(0, 1, 100)).toBe('M -86.6 50 A 100 100 0 1 1 86.6 50');
    expect(gaugeArc(0, 0.25, 100)).toBe('M -86.6 50 A 100 100 0 0 1 -86.6 -50');
  });

  it('sums up both directions with the worse of each link figure', () => {
    const upload = { ...phase, direction: 'upload' as const, steadyKbps: 1320, rttMs: 612.4, jitterMs: 9, lossPct: 3.1 };
    const result = { ...job().result!, phases: [phase, upload] };
    expect(summaryOf(result)).toMatchObject({ download: phase, upload, idleRttMs: 310, loadedRttMs: 612, jitterMs: 22.4, lossPct: 3.1 });
    expect(announcement(result)).toBe('Download 91.2 kbit/s, upload 1.32 Mbit/s, round trip 612 ms, 3.1 % lost.');
    expect(announcement({ ...result, phases: [] })).toBe('Nothing was measured.');
    expect(radioText(null)).toBeNull();
    expect(radioText({ modulation: 'OFDM MCS3, option 2', phyKbps: null })).toBe('Radio: OFDM MCS3, option 2');
  });
});
