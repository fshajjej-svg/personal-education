"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="card max-w-md text-center">
        <h1>Something went wrong</h1>
        <p className="mt-2 text-sm text-slate-500">{error.digest ? `Reference: ${error.digest}` : "Please try again."}</p>
        <button onClick={reset} className="btn-primary mt-4">Try again</button>
      </div>
    </main>
  );
}
