import i18n from '../i18n';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    credentials: 'include',
    headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) {
    let msg = i18n.t('common.errors.http', { status: res.status });
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      if (res.status >= 500 || res.status === 404) msg = i18n.t('common.errors.serverDown');
    }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}
