export type PetState = 'hidden' | 'idle' | 'listen' | 'carry' | 'celebrate';
export type PetFrame = 'stand' | 'sit' | 'walk' | 'run' | 'sniff' | 'turn';

/** 只用静态姿态切换，不把整图拖动伪装成奔跑。 */
export const PET_FRAME_BY_STATE: Record<Exclude<PetState, 'hidden'>, PetFrame> = {
  idle: 'stand',
  listen: 'sit',
  carry: 'walk',
  celebrate: 'turn',
};

export interface PetContext {
  enabled: boolean;
  typing: boolean;
  celebrating: boolean;
  carrying: boolean;
}

/** 输入时保持倾听，庆祝动作让位于用户的输入。 */
export function resolvePetState(context: PetContext): PetState {
  if (!context.enabled) return 'hidden';
  if (context.typing) return 'listen';
  if (context.celebrating) return 'celebrate';
  if (context.carrying) return 'carry';
  return 'idle';
}

export interface PetPosition {
  left: number;
  top: number;
}

export interface ClampPetPositionInput extends PetPosition {
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
  bottomInset?: number;
}

export function clampPetPosition(input: ClampPetPositionInput): PetPosition {
  const margin = Math.max(0, input.margin ?? 8);
  const bottomInset = Math.max(0, input.bottomInset ?? 0);
  const maxLeft = Math.max(margin, input.viewportWidth - input.width - margin);
  const maxTop = Math.max(
    margin,
    input.viewportHeight - input.height - margin - bottomInset,
  );

  return {
    left: Math.min(Math.max(input.left, margin), maxLeft),
    top: Math.min(Math.max(input.top, margin), maxTop),
  };
}

export function snapPetToSide(input: {
  left: number;
  width: number;
  viewportWidth: number;
  margin?: number;
}): number {
  const margin = Math.max(0, input.margin ?? 12);
  const leftEdge = margin;
  const rightEdge = Math.max(margin, input.viewportWidth - input.width - margin);
  return input.left < input.viewportWidth / 2 ? leftEdge : rightEdge;
}

export function canShowHint(input: {
  now: number;
  lastShownAt: number;
  typing: boolean;
  cooldownMs?: number;
}): boolean {
  if (input.typing) return false;
  return input.now - input.lastShownAt >= (input.cooldownMs ?? 45_000);
}

export interface PetPreferences {
  enabled: boolean;
  position: PetPosition | null;
}

const DEFAULT_PREFERENCES: PetPreferences = {
  enabled: true,
  position: null,
};

function normalizePosition(value: unknown): PetPosition | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { left?: unknown; top?: unknown };
  if (typeof record.left !== 'number' || typeof record.top !== 'number') return null;
  if (!Number.isFinite(record.left) || !Number.isFinite(record.top)) return null;
  return { left: record.left, top: record.top };
}

/** 坏掉的本地偏好不阻止宠物出现。 */
export function parsePetPreferences(raw: string | null): PetPreferences {
  if (!raw) return { ...DEFAULT_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as { enabled?: unknown; position?: unknown } | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PREFERENCES };
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      position: normalizePosition(parsed.position),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function serializePetPreferences(preferences: PetPreferences): string {
  return JSON.stringify({
    enabled: preferences.enabled,
    position: preferences.position,
  });
}
