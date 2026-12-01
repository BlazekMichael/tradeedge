'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { userClient } from '../supabase/server';
import { safeNext } from './session';

const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const to = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params)}`;

export async function signIn(fd: FormData): Promise<void> {
  const next = safeNext(fd.get('next'));
  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithPassword({ email: field(fd, 'email'), password: String(fd.get('password') ?? '') });
  if (error) redirect(to('/login', { error: error.message, next }));
  redirect(next);
}

export async function signUp(fd: FormData): Promise<void> {
  const email = field(fd, 'email');
  const password = String(fd.get('password') ?? '');
  if (password.length < 8) redirect(to('/signup', { error: 'Password must be at least 8 characters' }));

  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https');
  const supabase = await userClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${proto}://${host}/auth/callback` },
  });
  if (error) redirect(to('/signup', { error: error.message }));
  // With "Confirm email" on there is no session yet; with it off the user is already signed in.
  redirect(data.session ? '/dashboard' : to('/login', { message: 'Check your email to confirm your account, then sign in.' }));
}

export async function signOut(): Promise<void> {
  const supabase = await userClient();
  await supabase.auth.signOut();
  redirect('/login');
}
