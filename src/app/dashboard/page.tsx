import Link from 'next/link';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, btn } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { normalizeFormat, applyOverride } from '@/lib/format';

type SP = Promise<{ error?: string }>;

function describe(f: ReturnType<typeof normalizeFormat>) {
  const tep = f.tep === 'none' ? '' : ` · ${f.tep.toUpperCase()}`;
  return `${f.is_dynasty ? 'Dynasty' : 'Redraft'} · ${f.num_qbs === 2 ? 'Superflex/2QB' : '1QB'} · ${f.num_teams} teams · ${f.ppr === 1 ? 'PPR' : f.ppr === 0.5 ? 'Half PPR' : 'Standard'}${tep}`;
}

async function Content({ searchParams }: { searchParams: SP }) {
  const [{ supabase, user }, sp] = await Promise.all([requireUser(), searchParams]);
  const { data: leagues, error } = await supabase
    .from('leagues')
    .select('id,name,season,detected_format,format_override,last_synced_at')
    .order('created_at', { ascending: true });

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your leagues</h1>
        <Link href="/leagues/link" className={btn}>
          Link a Sleeper league
        </Link>
      </div>
      {(sp.error || error) && <Notice kind="error">{sp.error ?? error?.message}</Notice>}
      {!leagues || leagues.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          No leagues yet. Link your Sleeper account to get started.
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {leagues.map((l) => {
            const f = applyOverride(normalizeFormat(l.detected_format), l.format_override);
            return (
              <li key={l.id}>
                <Link
                  href={`/leagues/${l.id}`}
                  className="block rounded-lg border border-zinc-200 p-4 hover:border-emerald-500 dark:border-zinc-800"
                >
                  <div className="font-medium">{l.name}</div>
                  <div className="mt-1 text-sm text-zinc-500">{describe(f)}</div>
                  <div className="mt-1 text-xs text-zinc-400">
                    {l.season} season{l.format_override ? ' · format overridden' : ''}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </AppShell>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
