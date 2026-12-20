export type ApiErrorCode =
  | 'INVALID_REQUEST'
  | 'INVALID_RESPONSE'
  | 'NOT_FOUND'
  | 'UNAVAILABLE'
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'SERVER';
export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly status?: number,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Request aborted', 'AbortError');
}
export const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === 'AbortError';
