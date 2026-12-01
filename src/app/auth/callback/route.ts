import { NextResponse } from 'next/server';
import { safeNext } from '@/lib/auth/session';
import { userClient } from '@/lib/supabase/server';

/** Email-confirmation landing: swaps the one-time code for a session cookie. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (code) {
    const supabase = await userClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext(url.searchParams.get('next')), url.origin));
  }
  return NextResponse.redirect(new URL('/login?error=Could%20not%20confirm%20that%20link', url.origin));
}
