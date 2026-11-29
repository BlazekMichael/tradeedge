import { adminClient } from '../src/lib/supabase/admin';
import { ALL_JOBS, runJobs, type JobName } from '../src/lib/ingest/jobs';

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(`--${name}`);
  const opt = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };

  const target = args.find((a) => !a.startsWith('--') && a !== opt('season') && a !== opt('format-id')) ?? 'all';
  const jobs: JobName[] = target === 'all' ? ALL_JOBS : ALL_JOBS.filter((j) => j === target);
  if (jobs.length === 0) {
    console.error(`Unknown job "${target}". Use: all | ${ALL_JOBS.join(' | ')}`);
    return 2;
  }

  const steps = await runJobs(adminClient(), jobs, {
    force: flag('force'),
    season: opt('season') ? Number(opt('season')) : undefined,
    formatId: opt('format-id') ? Number(opt('format-id')) : undefined,
  });
  console.log(JSON.stringify(steps, null, 2));
  return steps.every((s) => s.ok) ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
