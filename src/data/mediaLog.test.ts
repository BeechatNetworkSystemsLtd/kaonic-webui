import { describe, expect, it } from 'vitest';
import type { MediaEvent } from '@/api';
import { mergeMediaLog } from './mediaLog';

const event = (id: number, atMs: number, count = 1): MediaEvent => ({ id, atMs, level: 'info', origin: 'gstreamer', message: `event ${id}`, count });

describe('media log', () => {
  it('adds new events in local time and moves repeated ones to the end', () => {
    const first = mergeMediaLog(undefined, { log: 1, seq: 2, nowMs: 1000, events: [event(1, 400), event(2, 900)] }, 501_000);
    expect(first.events.map((entry) => entry.atMs)).toEqual([500_400, 500_900]);
    const next = mergeMediaLog(first, { log: 1, seq: 3, nowMs: 3000, events: [event(1, 3000, 2)] }, 503_000);
    expect(next.events.map((entry) => [entry.id, entry.count, entry.atMs])).toEqual([
      [2, 1, 500_900],
      [1, 2, 503_000],
    ]);
  });

  it('starts again with a restarted hub', () => {
    const first = mergeMediaLog(undefined, { log: 1, seq: 9, nowMs: 0, events: [event(9, 0)] }, 0);
    expect(mergeMediaLog(first, { log: 2, seq: 1, nowMs: 0, events: [event(1, 0)] }, 0).events.map((entry) => entry.id)).toEqual([1]);
  });
});
