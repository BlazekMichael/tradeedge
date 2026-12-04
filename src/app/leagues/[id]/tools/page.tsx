import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GROUPS = [
  {
    title: 'Make trades',
    tools: [
      { path: 'trades', name: 'Find trades', text: 'Ideas that help both teams, plus a finder for a specific player.' },
      { path: 'offers', name: 'Offer check', text: 'Grade an offer you got and see counter-offers.' },
      { path: 'block', name: 'Trade block', text: 'Shop your players and see what each team could send back.' },
      { path: 'teams', name: 'League mates', text: 'Every team ranked by how well it fits yours.' },
      { path: 'history', name: 'Trade history', text: 'Trades in your league and how they have aged.' },
    ],
  },
  {
    title: 'Manage your team',
    tools: [
      { path: 'waivers', name: 'Waivers', text: 'Best free agents to pick up.' },
      { path: 'lineup', name: 'Start / sit', text: 'Best lineup and injury replacements.' },
      { path: 'rookies', name: 'Rookies', text: 'Rookie rankings and who is left at your picks.' },
      { path: 'outlook', name: 'Playoff outlook', text: 'Odds, projected wins and schedule difficulty.' },
    ],
  },
];

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const { data: lg } = await supabase.from('leagues').select('name').eq('id', id).maybeSingle();
  if (!lg) notFound();
  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {lg.name}</Link></div>
      <h1>Trade tools</h1>
      {GROUPS.map((g) => (
        <section key={g.title} className="mt-6">
          <h2 className="mb-2 text-ink">{g.title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {g.tools.map((t) => (
              <li key={t.path}>
                <Link href={`/leagues/${id}/${t.path}`} className="pixel-card block h-full p-3 no-underline">
                  <span className="block text-sm">{t.name}</span>
                  <span className="mt-1 block text-base text-zinc-600">{t.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </AppShell>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
