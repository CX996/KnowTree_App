import { describe, expect, it } from 'vitest';
import { localDateKey, parseIsoOrNull } from './date';

describe('localDateKey', () => {
  it('uses the local calendar date instead of the UTC date', () => {
    const localMidnight = new Date(2026, 10, 11, 0, 30);
    expect(localDateKey(localMidnight)).toBe('2026-11-11');
  });

  it('pads month and day', () => {
    expect(localDateKey(new Date(2026, 0, 5, 12, 0))).toBe('2026-01-05');
  });
});

describe('parseIsoOrNull', () => {
  it('returns an ISO string for valid dates', () => {
    expect(parseIsoOrNull('2026-01-02T03:04:05.000Z')).toBe('2026-01-02T03:04:05.000Z');
  });

  it('returns null for missing or invalid dates', () => {
    expect(parseIsoOrNull(undefined)).toBeNull();
    expect(parseIsoOrNull(null)).toBeNull();
    expect(parseIsoOrNull('not-a-date')).toBeNull();
  });
});
