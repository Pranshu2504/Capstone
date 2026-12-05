import { API_BASE_URL } from '@/config/api';
import { identityHeaders } from '@/lib/identity';
import { NetworkUnreachableError, resilientFetch, type ResilientFetchOptions } from './resilientFetch';

// Set by AuthContext whenever the Supabase session changes. A plain module
// closure avoids a circular import between api/client.ts and context/AuthContext.tsx.
let authTokenGetter: () => string | null = () => null;
export function setAuthTokenGetter(fn: () => string | null): void {
  authTokenGetter = fn;
}
/** Read the current session token — for callers that build their own request. */
export function getAuthToken(): string | null {
  return authTokenGetter();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Warms the API so the next real request does not pay the wake-up cost. */
export function warmUpApi(): void {
  void fetch(`${API_BASE_URL}/health`).catch(() => {
    /* Best effort — every request retries on its own anyway. */
  });
}

/** Thin typed fetch wrapper around the ZORA backend. */
export async function apiFetch<T>(path: string, init: RequestInit = {}, options?: ResilientFetchOptions): Promise<T> {
  const url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;

  let response: Response;
  try {
    // Token is read per attempt: a cold start can outlast a refresh, and a
    // retry carrying the old bearer would 401 for the wrong reason.
    response = await resilientFetch(url, async () => {
      const who = await identityHeaders(getAuthToken());
      return {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...who,
          ...init.headers,
        },
      };
    }, options);
  } catch (cause) {
    throw new ApiError(
      0,
      cause instanceof NetworkUnreachableError
        ? cause.message
        : `Cannot reach the ZORA API at ${API_BASE_URL}`,
      cause,
    );
  }

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      (payload as { error?: string } | null)?.error ?? `Request failed (${response.status})`;
    throw new ApiError(response.status, message, (payload as { details?: unknown } | null)?.details);
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  /** For work that takes a while and costs money: one long attempt, never sent twice. */
  slowPost: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) }, { attemptTimeoutMs: 110_000, totalBudgetMs: 1 }),
  delete: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }),
};

export { API_BASE_URL };
