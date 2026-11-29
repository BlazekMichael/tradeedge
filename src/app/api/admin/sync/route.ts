import { isAdminAuthorized, unauthorized } from '@/lib/auth/secrets';
import { adminClient } from '@/lib/supabase/admin';
import { ALL_JOBS, runJobs, type JobName } from '@/lib/ingest/jobs';

export const maxDuration = 300;

/**
 * POST /api/admin/sync   (header: x-admin-secret)
 * body: { jobs?: ("sleeper-players"|"nflverse"|"fantasycalc"|"scores")[] | "all",
 *         force?: boolean, season?: number, format_id?: number }
 * `force` skips the freshness guards for Sleeper players and nflverse stats only.
 * It cannot override the FantasyCalc 3-hour limit.
 */
export async function POST(req: Request) {
  if (!isAdminAuthorized(req)) return unauthorized();

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    /* empty body = defaults */
  }

  const requested = body.jobs ?? 'all';
  const jobs: JobName[] =
    requested === 'all'
      ? ALL_JOBS
      : Array.isArray(requested)
        ? (requested.filter((j): j is JobName => ALL_JOBS.includes(j as JobName)) as JobName[])
        : [];
  if (jobs.length === 0) {
    return Response.json({ error: `jobs must be "all" or a list of ${ALL_JOBS.join(', ')}` }, { status: 400 });
  }
  const season = body.season == null ? undefined : Number(body.season);
  const formatId = body.format_id == null ? undefined : Number(body.format_id);
  if ((season !== undefined && !Number.isInteger(season)) || (formatId !== undefined && !Number.isInteger(formatId))) {
    return Response.json({ error: 'season and format_id must be integers' }, { status: 400 });
  }

  // Run in the order the pipeline needs, regardless of the order requested.
  const ordered = ALL_JOBS.filter((j) => jobs.includes(j));
  const steps = await runJobs(adminClient(), ordered, { force: body.force === true, season, formatId });
  return Response.json({ steps }, { status: steps.every((s) => s.ok) ? 200 : 207 });
}
