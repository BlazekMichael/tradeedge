'use client';

import Link from 'next/link';

/** Shown when a page throws. The scene stays behind it so the app still looks like itself. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="pixel-card mx-auto mt-32 max-w-xl px-5 py-6 text-center">
      <h1 className="mb-2">Fumble!</h1>
      <p className="text-base">Something went wrong loading this page. Your data is safe. Try again, or head back to your leagues.</p>
      <div className="mt-4 flex justify-center gap-3">
        <button type="button" onClick={reset} className="pixel-btn">Try again</button>
        <Link href="/dashboard" className="pixel-btn-ghost">Your leagues</Link>
      </div>
    </main>
  );
}
