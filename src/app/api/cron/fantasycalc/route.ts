import { isCronAuthorized, unauthorized } from '@/lib/auth/secrets';
import { adminClient } from '@/lib/supabase/admin';
import { runJobThenScores } from '@/lib/ingest/jobs';

export const maxDuration = 300;

/** Every 4h (vercel.json). The 3h-per-format rule is enforced inside the job and by a DB trigger. */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return unauthorized();
  const steps = await runJobThenScores(adminClient(), 'fantasycalc');
  return Response.json({ steps }, { status: steps.every((s) => s.ok) ? 200 : 500 });
}
