"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto max-w-xl p-6 pt-20 font-hand">
    <section className="doodle-card p-6" role="alert">
      <h1 className="font-display text-2xl font-bold">Could not open the notebook</h1>
      <p className="mt-3">Try again. Your local records have not been cleared. If the problem continues, reconnect to the internet and refresh the page.</p>
      <button className="doodle-btn mt-4" onClick={reset}>Try again</button>
      <button className="doodle-btn ml-3 mt-4" onClick={() => window.location.reload()}>Reload</button>
    </section>
  </main>;
}
