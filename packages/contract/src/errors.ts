export type KnowTreeErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_RESPONSE'
  | 'AI_REQUEST_FAILED'
  | 'NETWORK_UNAVAILABLE'
  | 'SERVER_ERROR';

const DEFAULT_STATUS: Record<KnowTreeErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  AI_NOT_CONFIGURED: 503,
  AI_TIMEOUT: 504,
  AI_INVALID_RESPONSE: 502,
  AI_REQUEST_FAILED: 502,
  NETWORK_UNAVAILABLE: 503,
  SERVER_ERROR: 500,
};

const RETRYABLE: readonly KnowTreeErrorCode[] = [
  'AI_TIMEOUT',
  'AI_REQUEST_FAILED',
  'NETWORK_UNAVAILABLE',
  'SERVER_ERROR',
];

export interface KnowTreeErrorOptions {
  status?: number;
  fields?: Record<string, string>;
  retryable?: boolean;
}

export class KnowTreeError extends Error {
  readonly code: KnowTreeErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly retryable: boolean;

  constructor(code: KnowTreeErrorCode, message: string, options: KnowTreeErrorOptions = {}) {
    super(message);
    this.name = 'KnowTreeError';
    this.code = code;
    this.status = options.status ?? DEFAULT_STATUS[code];
    this.fields = options.fields;
    this.retryable = options.retryable ?? RETRYABLE.includes(code);
  }
}

export function isKnowTreeError(error: unknown): error is KnowTreeError {
  return error instanceof KnowTreeError;
}

export function toKnowTreeError(error: unknown): KnowTreeError {
  if (error instanceof KnowTreeError) return error;
  if (error instanceof Error) return new KnowTreeError('SERVER_ERROR', error.message);
  return new KnowTreeError('SERVER_ERROR', '服务暂时不可用');
}
