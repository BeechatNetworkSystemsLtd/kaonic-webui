import { describe, expect, it } from 'vitest';
import { bySerial } from './nodeLabel';

describe('naming nodes by serial', () => {
  const KNOWN = 'a41f0c7be9d24836b05e1f7a2c9d6e30';
  const name = bySerial([
    { id: KNOWN, serial: '20263204-LE7I7STVTAOZUMOR' },
    { id: 'b52f0c7be9d24836b05e1f7a2c9d6e31' },
    { id: 'c63f0c7be9d24836b05e1f7a2c9d6e32', serial: 'unknown' },
  ]);

  it('uses six characters of the serial', () => {
    expect(name(KNOWN)).toBe('LE7I7S');
  });

  it('falls back to the short id', () => {
    expect(name('b52f0c7be9d24836b05e1f7a2c9d6e31')).toBe('b52f..6e31');
    expect(name('c63f0c7be9d24836b05e1f7a2c9d6e32')).toBe('c63f..6e32');
    expect(name('d74f0c7be9d24836b05e1f7a2c9d6e33')).toBe('d74f..6e33');
  });
});
