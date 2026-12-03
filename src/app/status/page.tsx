import Link from 'next/link';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { AppShell, Loading, Notice } from '@/components/ui';
import { loadHealth, type Check, type Overall } from '@/lib/health';
import { adminClient } from '@/lib/supabase/admin';
import { userClient } from '@/lib/supabase/server';

const BADGE: Record<string, string> = { ok: 'bg-emerald-600 text-white', warn: 'bg-amber-100 text-amber-900', stale: 'bg-red-600 text-white' };
const WORD: Record<string, string> = { ok: 'OK', warn: 'Warning', stale: 'Stale' };
const HEADLINE: Record<Overall, string> = {
  ok: 'All systems go',
  degraded: 'Playing through a minor injury',
  down: 'Data is out of date',
};

const fmtAge = (h: number | null) => (h == null ? 'never' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${h.toFixed(1)} h ago` : `${(h / 24).toFixed(1)} days ago`);

async function Content() {
  await connection();
  let email: string | null = null;
  try {
    const db = await userClient();
    const { data } = await db.auth.getUser();
    email = data.user?.email ?? null;
  } catch {
    /* public page */
  }

  let report: Awaited<ReturnType<typeof loadHealth>> | null = null;
  try {
    report = await loadHealth(adminClient());
  } catch {
    report = null;
  }

  return (
    <AppShell email={email}>
      <h1>Scoreboard: data status</h1>
      {!report ? (
        <div className="mt-4"><Notice kind="error">The status check could not read the database.</Notice></div>
      ) : (
        <>
          <p className="mt-3 text-xl">
            <span className={`pixel-badge mr-2 ${report.status === 'ok' ? 'bg-emerald-600 text-white' : report.status === 'degraded' ? 'bg-amber-100 text-amber-900' : 'bg-red-600 text-white'}`}>
              {report.status}
            </span>
            {HEADLINE[report.status]}
          </p>
          <ul className="mt-4 space-y-2">
            {report.checks.map((c: Check) => (
              <li key={c.source} className="flex flex-wrap items-center justify-between gap-2 border-[3px] border-ink bg-white p-3">
                <div>
                  <div className="text-xl">{c.label}</div>
                  <div className="text-base text-zinc-500">
                    Last good run {fmtAge(c.ageHours)} · expected within {c.maxAgeHours >= 48 ? `${Math.round(c.maxAgeHours / 24)} days` : `${c.maxAgeHours} h`}
                    {c.reason ? ` · ${c.reason}` : ''}
                  </div>
                </div>
                <span className={`pixel-badge ${BADGE[c.state]}`}>{WORD[c.state]}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-base text-zinc-500">
            Checked {new Date(report.checkedAt).toLocaleString('en-US', { timeZone: 'UTC' })} UTC. Machines can read the same data at <code>/api/health</code>.
          </p>
        </>
      )}
      <p className="mt-4"><Link href="/explore" className="underline">Back to the explorer</Link></p>
    </AppShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
