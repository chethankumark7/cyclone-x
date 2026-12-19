export class ApiError extends Error {
  status: number;
  source?: string;
  constructor(message: string, status = 0, source?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.source = source;
  }
}

type ErrorPayload = { error?: { message?: string; source?: string; type?: string }; detail?: unknown };

export async function apiGet<T>(path: string, signal?:AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/py${path}`, { cache: 'no-store', signal:signal??AbortSignal.timeout(path.startsWith('/cyclones/historical') ? 210000 : 60000) });
  } catch {
    throw new ApiError('The CYCLONE-X API is not reachable. Please retry in a moment.');
  }
  return parse<T>(res);
}

export async function apiPostForm<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/py${path}`, { method: 'POST', body: form, signal:AbortSignal.timeout(240000) });
  } catch {
    throw new ApiError('The CYCLONE-X API is not reachable. Please retry in a moment.');
  }
  return parse<T>(res);
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON error page (for example a proxy failure)
  }
  if (!res.ok) {
    const payload = (data || {}) as ErrorPayload;
    const message =
      (payload.error && payload.error.message) ||
      (typeof payload.detail === 'string' ? payload.detail : null) ||
      `Request failed with HTTP ${res.status}.`;
    throw new ApiError(message, res.status, payload.error?.source);
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'An unexpected error occurred.';
}
