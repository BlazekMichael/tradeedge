import { isCronAuthorized, unauthorized } from '@/lib/auth/secrets';
import { adminClient } from '@/lib/supabase/admin';
import { runJobThenScores } from '@/lib/ingest/jobs';

export const maxDuration = 300;

/** Weekly (Wed 09:00 UTC): nflverse stats + ffopportunity xFP + snap counts, then rollups. */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return unauthorized();
  const steps = await runJobThenScores(adminClient(), 'nflverse');
  return Response.json({ steps }, { status: steps.every((s) => s.ok) ? 200 : 500 });
}
