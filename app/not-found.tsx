import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-[70vh] max-w-3xl place-items-center px-5 text-center">
      <div>
        <p className="font-mono text-sm text-[var(--muted)]">404 / route not found</p>
        <h1 className="mt-3 text-3xl font-semibold">This page is not available</h1>
        <Link className="mt-6 inline-flex h-10 items-center rounded-md border border-[var(--border)] px-4 text-sm font-semibold hover:bg-[var(--surface)]" href="/">
          Return home
        </Link>
      </div>
    </main>
  );
}
