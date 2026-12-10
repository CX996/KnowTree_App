import { describe, expect, it } from 'vitest';
import { nextReminderAt, reminderBody } from './notifications';

describe('nextReminderAt', () => {
  it('schedules later today when the time has not passed', () => {
    const next = nextReminderAt(new Date(2026, 10, 11, 9, 0, 0), '20:00');
    expect(next).toEqual(new Date(2026, 10, 11, 20, 0, 0));
  });

  it('schedules tomorrow when the time already passed', () => {
    const next = nextReminderAt(new Date(2026, 10, 11, 21, 15, 0), '20:00');
    expect(next).toEqual(new Date(2026, 10, 12, 20, 0, 0));
  });

  it('falls back to 20:00 for an invalid time', () => {
    const next = nextReminderAt(new Date(2026, 10, 11, 9, 0, 0), 'nonsense');
    expect(next).toEqual(new Date(2026, 10, 11, 20, 0, 0));
  });
});

describe('reminderBody', () => {
  it('mentions how many reviews are still pending', () => {
    expect(reminderBody(2)).toContain('2');
    expect(reminderBody(1)).toContain('1');
  });

  it('celebrates a finished day', () => {
    expect(reminderBody(0)).toContain('完成');
  });
});
