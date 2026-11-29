import { isCronAuthorized, unauthorized } from '@/lib/auth/secrets';
import { adminClient } from '@/lib/supabase/admin';
import { runJob } from '@/lib/ingest/jobs';

export const maxDuration = 300;

/** Daily: Sleeper player universe, then the nflverse id crosswalk. */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return unauthorized();
  const steps = await runJob(adminClient(), 'sleeper-players');
  return Response.json({ steps }, { status: steps.every((s) => s.ok) ? 200 : 500 });
}
