import type { User } from '@supabase/supabase-js';
import { redirect } from 'next/navigation';
import type { Db } from '../supabase/admin';
import { userClient } from '../supabase/server';

/** getUser() re-validates the token with Supabase (getSession() only reads the cookie). */
export async function requireUser(): Promise<{ supabase: Db; user: User }> {
  const supabase = await userClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect('/login');
  return { supabase, user: data.user };
}

/** Only same-site relative paths: stops "?next=https://evil" open redirects. */
export function safeNext(next: unknown, fallback = '/dashboard'): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\')
    ? next
    : fallback;
}
