import { Suspense } from 'react';
import { AuthForm } from '@/components/AuthForm';
import { Loading } from '@/components/ui';
import { signUp } from '@/lib/auth/actions';

type SP = Promise<{ error?: string }>;

async function Content({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <AuthForm
      title="Create your account"
      action={signUp}
      submit="Sign up"
      error={sp.error}
      newPassword
      footer={{ text: 'Already registered?', href: '/login', label: 'Sign in' }}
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
