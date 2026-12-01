import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { Db } from './admin';

/**
 * Per-request client acting as the signed-in user (anon key + the user's session cookie).
 * Row level security applies. Call only on the server, inside a request.
 */
export async function userClient(): Promise<Db> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set');
  const store = await cookies();
  // Supabase checks session expiry against the clock. Next.js only allows that at request time,
  // not while prerendering, so opt this client into request-time rendering.
  await connection();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          /* called from a Server Component: the proxy refreshes the session instead */
        }
      },
    },
  });
}
