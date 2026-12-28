// Authentication lives entirely in same-origin HttpOnly cookies.
// This non-secret ID only guards against stale requests after an account switch.
let viewer: number | null = null;
export const setViewer = (id: number | null) => { viewer = id; };

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string, public retryAfter = 0) {
    super(message);
  }
}

type Options = { method?: string; body?: unknown; formData?: FormData; signal?: AbortSignal };

export async function api<T>(path: string, { method = 'GET', body, formData, signal }: Options = {}): Promise<T> {
  const requestedBy = viewer;
  const res = await fetch(path, {
    method, signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: {
      'X-UIT-Request': '1',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(requestedBy ? { 'X-UIT-Viewer': String(requestedBy) } : {}),
    },
    body: formData ?? (body ? JSON.stringify(body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    if (requestedBy && viewer === requestedBy && res.status === 401 && data?.code === 'SESSION_ENDED') {
      window.dispatchEvent(new Event('uit:expired'));
    }
    throw new ApiError(data?.error || 'Could not complete that request. Try again.', res.status, data?.code,
      Number(res.headers.get('Retry-After') || 0));
  }
  if (requestedBy && viewer !== requestedBy) throw new ApiError('This session changed.', 401);
  return data as T;
}
