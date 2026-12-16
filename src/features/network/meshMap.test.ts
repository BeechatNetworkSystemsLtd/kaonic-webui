import { describe, expect, it } from 'vitest';
import { meshName } from './meshMap';

describe('mesh-mapped networks', () => {
  it('names a /24 by its first three numbers, anything else by its CIDR', () => {
    expect(meshName('10.79.63.0/24')).toBe('10.79.63.x');
    expect(meshName('10.79.63.128/25')).toBe('10.79.63.128/25');
    expect(meshName('nonsense')).toBe('nonsense');
  });
});
