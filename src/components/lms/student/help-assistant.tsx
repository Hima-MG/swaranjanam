"use client";

import { ArrowLeft, BookOpen, CalendarClock, CreditCard, MessagesSquare, Mic, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

/** WhatsApp glyph (lucide has no brand icons). */
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.42.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35ZM12.05 21.5h-.01a9.4 9.4 0 0 1-4.79-1.31l-.34-.2-3.56.93.95-3.47-.22-.36a9.38 9.38 0 0 1-1.44-5.01c0-5.19 4.23-9.41 9.42-9.41 2.52 0 4.88.98 6.66 2.76a9.35 9.35 0 0 1 2.75 6.66c0 5.19-4.23 9.41-9.42 9.41Zm8.02-17.43A11.27 11.27 0 0 0 12.05.75C5.8.75.72 5.83.72 12.08c0 2 .52 3.95 1.52 5.67L.62 23.25l5.63-1.48a11.3 11.3 0 0 0 5.8 1.48c6.25 0 11.33-5.08 11.33-11.33 0-3.03-1.18-5.87-3.31-8Z" />
    </svg>
  );
}

interface Topic {
  id: string;
  label: string;
  icon: typeof BookOpen;
  tips: string[];
  link?: { href: string; label: string };
  message: string;
}

const TOPICS: Topic[] = [
  {
    id: "course",
    label: "Course help",
    icon: BookOpen,
    tips: [
      "Open a course from “My Learning” to see its lessons. Completed lessons show a gold tick.",
      "New notes, audio and videos from your batch are under “Recently Added Materials”.",
    ],
    link: { href: "/dashboard#materials", label: "Go to learning materials" },
    message: "Hello Swaraanjanam, I need help with my course.",
  },
  {
    id: "payment",
    label: "Payment help",
    icon: CreditCard,
    tips: [
      "Your fees, packages and receipts are on the Payments page.",
      "If a payment does not show yet, it may still be waiting for the academy to verify it.",
    ],
    link: { href: "/dashboard/billing", label: "Open payments & receipts" },
    message: "Hello Swaraanjanam, I need help with a payment.",
  },
  {
    id: "schedule",
    label: "Class schedule",
    icon: CalendarClock,
    tips: [
      "Your next class and its Join Class button are under “Next Class” on your dashboard.",
      "Class times are shown in Indian Standard Time (IST).",
    ],
    link: { href: "/dashboard#next-class", label: "See my next class" },
    message: "Hello Swaraanjanam, I have a question about my class schedule.",
  },
  {
    id: "recording",
    label: "Recording submission",
    icon: Mic,
    tips: [
      "Press “Submit Recording”, then “Record now” or choose an audio file (MP3, M4A, AAC, WAV or OGG).",
      "Your teacher’s feedback appears with the recording. If it says “Needs correction”, you can resubmit.",
    ],
    link: { href: "/dashboard/submissions#new", label: "Submit a recording" },
    message: "Hello Swaraanjanam, I need help submitting my practice recording.",
  },
];

/** Topic that matches the page the student is on, for the prefilled WhatsApp message. */
function topicForPath(pathname: string): Topic | null {
  if (pathname.startsWith("/dashboard/submissions") || pathname.includes("/lessons/")) return TOPICS[3];
  if (pathname.startsWith("/dashboard/billing") || pathname.startsWith("/dashboard/enrol")) return TOPICS[1];
  if (pathname.startsWith("/dashboard/courses")) return TOPICS[0];
  return null;
}

const whatsappLink = (base: string, message: string) => `${base}?text=${encodeURIComponent(message)}`;

/**
 * One floating support launcher on every student page. It opens the guided
 * help panel; "Chat on WhatsApp" inside it opens the academy's configured
 * WhatsApp chat, prefilled for the current topic or page.
 */
export function HelpAssistant({ whatsappUrl }: { whatsappUrl: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [topicId, setTopicId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const topic = TOPICS.find((t) => t.id === topicId) ?? null;
  const pageTopic = topicForPath(pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Prefilled for the topic being read, else for the page the student is on.
  const chatUrl = whatsappLink(whatsappUrl, (topic ?? pageTopic)?.message ?? "Hello Swaraanjanam, I need some help with my learning.");

  return (
    <div className="pointer-events-none fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6">
      {open && (
        <div
          ref={panelRef}
          id="student-help-panel"
          tabIndex={-1}
          role="dialog"
          aria-label="Help"
          className="pointer-events-auto flex max-h-[min(70vh,32rem)] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-gold/30 bg-card shadow-[0_18px_40px_-12px_rgba(74,18,28,0.35)] outline-none motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
        >
          <div className="flex items-center justify-between gap-2 bg-maroon px-4 py-3 text-cream">
            <div className="flex items-center gap-2">
              {topic && (
                <button type="button" onClick={() => setTopicId(null)} className="rounded p-1 transition-colors hover:bg-cream/10" aria-label="Back to help topics">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </button>
              )}
              <p className="font-heading text-lg font-semibold">{topic ? topic.label : "How can we help?"}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded p-1 transition-colors hover:bg-cream/10" aria-label="Close help">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-col gap-3 overflow-y-auto p-4">
            {!topic ? (
              <>
                <p className="text-sm text-muted-foreground">Choose a topic for a quick answer.</p>
                <ul className="grid grid-cols-2 gap-2">
                  {TOPICS.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => setTopicId(t.id)}
                        className="flex h-full w-full flex-col items-start gap-2 rounded-xl border border-border bg-ivory p-3 text-left text-sm font-medium text-brown transition-colors hover:border-gold/60 hover:bg-gold-soft/40 active:bg-gold-soft/60"
                      >
                        <t.icon className="size-4 text-maroon" aria-hidden="true" />
                        {t.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <ul className="flex flex-col gap-2 text-sm text-brown">
                  {topic.tips.map((tip) => (
                    <li key={tip} className="rounded-xl bg-ivory p-3">
                      {tip}
                    </li>
                  ))}
                </ul>
                {topic.link && (
                  <Button asChild size="sm" className="self-start" onClick={() => setOpen(false)}>
                    <Link href={topic.link.href}>{topic.link.label}</Link>
                  </Button>
                )}
              </>
            )}
            <div className="mt-1 flex flex-col gap-2 border-t border-border pt-3">
              <p className="text-xs text-muted-foreground">Still need help? Message the academy.</p>
              <Button asChild variant="outline" className="border-maroon/30 text-maroon hover:bg-maroon-soft">
                <a href={chatUrl} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon className="size-4 text-gold" />
                  Chat on WhatsApp
                  <span className="sr-only"> (opens WhatsApp)</span>
                </a>
              </Button>
            </div>
          </div>
        </div>
      )}
      <div className="group pointer-events-auto relative">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={open ? "student-help-panel" : undefined}
          aria-label={open ? "Close help" : "Need help?"}
          className="flex size-14 items-center justify-center rounded-full bg-maroon text-cream shadow-[0_10px_24px_-8px_rgba(74,18,28,0.55)] ring-2 ring-cream transition-[transform,box-shadow,background-color] duration-200 outline-none hover:-translate-y-0.5 hover:bg-maroon-deep hover:shadow-[0_14px_28px_-8px_rgba(74,18,28,0.6)] focus-visible:ring-3 focus-visible:ring-gold/70 active:translate-y-0 active:scale-95"
        >
          {open ? <X className="size-6" aria-hidden="true" /> : <MessagesSquare className="size-6 text-gold" strokeWidth={1.75} aria-hidden="true" />}
        </button>
        {!open && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-full mr-3 -translate-y-1/2 rounded-lg bg-brown px-2.5 py-1 text-xs font-medium whitespace-nowrap text-cream opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
          >
            Need Help?
          </span>
        )}
      </div>
    </div>
  );
}
