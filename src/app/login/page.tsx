import { Suspense } from 'react';
import { AuthForm } from '@/components/AuthForm';
import { Loading } from '@/components/ui';
import { safeNext } from '@/lib/auth/session';
import { signIn } from '@/lib/auth/actions';

type SP = Promise<{ error?: string; message?: string; next?: string }>;

async function Content({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <AuthForm
      title="Sign in to TradeEdge"
      action={signIn}
      submit="Sign in"
      error={sp.error}
      message={sp.message}
      next={safeNext(sp.next)}
      footer={{ text: 'New here?', href: '/signup', label: 'Create an account' }}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
