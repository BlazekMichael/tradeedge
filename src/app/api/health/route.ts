import { connection } from 'next/server';
import { loadHealth } from '@/lib/health';
import { adminClient } from '@/lib/supabase/admin';

/**
 * Public, read-only data freshness check for uptime monitors. 200 = healthy or degraded,
 * 503 = something is out of date. It reports states and ages only, never error text.
 */
export async function GET() {
  await connection();
  try {
    const report = await loadHealth(adminClient());
    return Response.json(report, { status: report.status === 'down' ? 503 : 200, headers: { 'cache-control': 'no-store' } });
  } catch {
    return Response.json({ status: 'down', error: 'health check failed' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}
