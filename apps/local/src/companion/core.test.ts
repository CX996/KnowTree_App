import { describe, expect, it } from 'vitest';
import {
  canShowHint,
  clampPetPosition,
  parsePetPreferences,
  resolvePetState,
  serializePetPreferences,
  snapPetToSide,
} from './core';

describe('resolvePetState', () => {
  it('hides the companion when disabled', () => {
    expect(
      resolvePetState({
        enabled: false,
        typing: true,
        celebrating: true,
        carrying: true,
      }),
    ).toBe('hidden');
  });

  it('listens while the user is typing, and never celebrates over input', () => {
    expect(
      resolvePetState({
        enabled: true,
        typing: true,
        celebrating: true,
        carrying: true,
      }),
    ).toBe('listen');
  });

  it('celebrates after a completed action', () => {
    expect(
      resolvePetState({
        enabled: true,
        typing: false,
        celebrating: true,
        carrying: false,
      }),
    ).toBe('celebrate');
  });

  it('carries the knowledge leaf when a hint is shown', () => {
    expect(
      resolvePetState({
        enabled: true,
        typing: false,
        celebrating: false,
        carrying: true,
      }),
    ).toBe('carry');
  });

  it('rests in idle by default', () => {
    expect(
      resolvePetState({
        enabled: true,
        typing: false,
        celebrating: false,
        carrying: false,
      }),
    ).toBe('idle');
  });
});

describe('clampPetPosition', () => {
  const viewport = {
    viewportWidth: 390,
    viewportHeight: 844,
    width: 96,
    height: 112,
    margin: 12,
    bottomInset: 76,
  };

  it('keeps the companion inside the visible safe area', () => {
    expect(clampPetPosition({ ...viewport, left: -40, top: 900 })).toEqual({
      left: 12,
      top: 644,
    });
    expect(clampPetPosition({ ...viewport, left: 500, top: 20 })).toEqual({
      left: 282,
      top: 20,
    });
  });

  it('does not collapse when the viewport is smaller than the companion', () => {
    expect(
      clampPetPosition({
        left: 0,
        top: 0,
        width: 120,
        height: 140,
        viewportWidth: 100,
        viewportHeight: 120,
        margin: 8,
        bottomInset: 40,
      }),
    ).toEqual({ left: 8, top: 8 });
  });
});

describe('snapPetToSide', () => {
  it('snaps to the nearest horizontal edge', () => {
    expect(snapPetToSide({ left: 30, width: 96, viewportWidth: 390 })).toBe(12);
    expect(snapPetToSide({ left: 260, width: 96, viewportWidth: 390 })).toBe(282);
  });
});

describe('canShowHint', () => {
  it('waits for the cooldown and stays quiet while typing', () => {
    expect(
      canShowHint({ now: 100_000, lastShownAt: 0, typing: false, cooldownMs: 45_000 }),
    ).toBe(true);
    expect(
      canShowHint({ now: 100_000, lastShownAt: 80_000, typing: false, cooldownMs: 45_000 }),
    ).toBe(false);
    expect(
      canShowHint({ now: 100_000, lastShownAt: 0, typing: true, cooldownMs: 45_000 }),
    ).toBe(false);
  });
});

describe('pet preferences', () => {
  it('falls back to a visible companion without a saved position', () => {
    expect(parsePetPreferences(null)).toEqual({ enabled: true, position: null });
    expect(parsePetPreferences('{')).toEqual({ enabled: true, position: null });
    expect(parsePetPreferences('{"enabled":false,"position":{"left":"x","top":2}}')).toEqual({
      enabled: false,
      position: null,
    });
  });

  it('round-trips a saved position', () => {
    const stored = serializePetPreferences({
      enabled: false,
      position: { left: 24, top: 180 },
    });
    expect(parsePetPreferences(stored)).toEqual({
      enabled: false,
      position: { left: 24, top: 180 },
    });
  });
});
