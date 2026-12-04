import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="pixel-card mx-auto mt-32 max-w-xl px-5 py-6 text-center">
      <h1 className="mb-2">Out of bounds</h1>
      <p className="text-base">That page or league could not be found.</p>
      <div className="mt-4 flex justify-center gap-3">
        <Link href="/dashboard" className="pixel-btn">Your leagues</Link>
        <Link href="/" className="pixel-btn-ghost">Home</Link>
      </div>
    </main>
  );
}
