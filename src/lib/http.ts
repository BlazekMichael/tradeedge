const UA = 'TradeEdge/0.2 (fantasy football analytics; data sync)';

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch with retries on network errors, 429 and 5xx (exponential backoff).
 * Other 4xx fail immediately. With allow404, a 404 resolves to null (e.g. a season with no file yet).
 */
export async function fetchRetry(
  url: string,
  init: RequestInit = {},
  opts: { retries?: number; allow404?: boolean; baseDelayMs?: number } = {},
): Promise<Response | null> {
  const retries = opts.retries ?? 3;
  const base = opts.baseDelayMs ?? 500;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        cache: 'no-store',
        redirect: 'follow',
        headers: { 'user-agent': UA, ...(init.headers ?? {}) },
      });
      if (res.ok) return res;
      if (res.status === 404 && opts.allow404) return null;
      if (res.status === 429 || res.status >= 500) lastErr = new HttpError(res.status, url);
      else throw new HttpError(res.status, url);
    } catch (e) {
      if (e instanceof HttpError && e.status !== 429 && e.status < 500) throw e;
      lastErr = e;
    }
    if (attempt < retries) await sleep(base * 2 ** attempt);
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function fetchJson<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchRetry(url, init);
  return (await res!.json()) as T;
}

export async function fetchText(url: string, allow404 = false): Promise<string | null> {
  const res = await fetchRetry(url, {}, { allow404 });
  return res ? await res.text() : null;
}
