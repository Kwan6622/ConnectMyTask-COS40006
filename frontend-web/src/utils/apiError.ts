/** Shape of the errors thrown by axios calls to the backend (and plain Errors). */
export type ApiError = Error & {
  code?: string;
  data?: { message?: string };
  response?: {
    status?: number;
    data?: {
      message?: string;
      error?: string;
      code?: string;
      details?: unknown;
      [key: string]: unknown;
    };
  };
};

/** Treat a caught value as an API error without `any`; every field stays optional. */
export function asApiError(caught: unknown): ApiError {
  return (caught ?? {}) as ApiError;
}

/** Backend message first, then the error's own message, then the fallback. */
export function getErrorMessage(caught: unknown, fallback: string): string {
  const error = asApiError(caught);
  return error.response?.data?.message || error.message || fallback;
}
