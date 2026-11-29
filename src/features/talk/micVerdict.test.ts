import { describe, expect, it } from 'vitest';
import { micVerdict } from './PttTestPanel';

describe('microphone test verdict', () => {
  const levels = (peakDbfs: number, clippedPct = 0) => ({ seconds: 5, peakDbfs, rmsDbfs: peakDbfs - 18, clippedPct });

  it('names clipping, silence, a quiet input and a good one', () => {
    expect(micVerdict(levels(0, 2)).tone).toBe('danger');
    expect(micVerdict(levels(-60)).text).toMatch(/Almost nothing/);
    expect(micVerdict(levels(-30)).tone).toBe('warn');
    expect(micVerdict(levels(-8)).text).toBe('Good level.');
  });
});
