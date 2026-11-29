import { timingSafeEqual } from 'node:crypto';

function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

function bearer(req: Request): string | null {
  const h = req.headers.get('authorization');
  return h && h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : null;
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Fails closed if the env var is unset. */
export function isCronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const got = bearer(req);
  return Boolean(secret && got && safeEqual(got, secret));
}

/** On-demand sync: `x-admin-secret: <ADMIN_SECRET>` (or a Bearer token). Fails closed if unset. */
export function isAdminAuthorized(req: Request): boolean {
  const secret = process.env.ADMIN_SECRET;
  const got = req.headers.get('x-admin-secret') ?? bearer(req);
  return Boolean(secret && got && safeEqual(got, secret));
}

export const unauthorized = () => Response.json({ error: 'unauthorized' }, { status: 401 });
