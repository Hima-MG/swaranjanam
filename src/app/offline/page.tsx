import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "You're offline",
  robots: { index: false },
};

/**
 * Shown by the service worker (public/sw.js) when a page can't load because the
 * device has no connection. Static and public: it contains no student data.
 */
export default function OfflinePage() {
  return (
    <main id="main" className="flex flex-1 items-center justify-center bg-cream px-6 py-16">
      <div className="flex max-w-sm flex-col items-center gap-5 text-center">
        {/* Plain <img>: the service worker caches this exact file; next/image URLs aren't cached. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="Swaraanjanam" width={96} height={96} className="rounded-full" />
        <h1 className="font-heading text-3xl text-maroon">You&apos;re offline</h1>
        <p className="text-brown-muted">
          We can&apos;t reach Swaraanjanam right now. Check your internet connection, then try again. Your lessons, classes and
          recordings will be here when you&apos;re back online.
        </p>
        <p className="rounded-xl border border-gold/40 bg-ivory px-4 py-3 text-sm text-brown">
          Nothing is submitted or paid while you&apos;re offline. Please resend any recording or payment once you&apos;re connected.
        </p>
        {/* A plain link so it works even if the page's scripts didn't load. */}
        <a
          href="/dashboard"
          className="inline-flex h-11 items-center justify-center rounded-full bg-maroon px-6 font-medium text-cream transition-colors hover:bg-maroon-deep active:scale-[0.98]"
        >
          Try again
        </a>
      </div>
    </main>
  );
}
