"use client";

import { ArrowLeft, BookOpen, CalendarClock, CreditCard, MessageCircle, Mic, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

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
      "Open a course from “My courses” to see its lessons. Completed lessons show a gold tick.",
      "Your batch’s notes, audio and videos are under “Learning materials”.",
    ],
    link: { href: "/dashboard#my-learning", label: "Go to learning materials" },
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
      "Upcoming classes and their Google Meet links are on your dashboard under “My classes”.",
      "Class times are shown in Indian Standard Time (IST).",
    ],
    link: { href: "/dashboard#classes", label: "See my classes" },
    message: "Hello Swaraanjanam, I have a question about my class schedule.",
  },
  {
    id: "recording",
    label: "Recording submission",
    icon: Mic,
    tips: [
      "Press “Submit recording”, then “Record now” or choose an audio file (MP3, M4A, AAC, WAV or OGG).",
      "Your teacher’s feedback appears with the recording. If it says “Needs correction”, you can resubmit.",
    ],
    link: { href: "/dashboard/submissions#new", label: "Submit a recording" },
    message: "Hello Swaraanjanam, I need help submitting my practice recording.",
  },
];

/** Floating guided help for the student area, ending in a prefilled WhatsApp chat with the academy. */
export function HelpAssistant({ whatsappUrl }: { whatsappUrl: string }) {
  const [open, setOpen] = useState(false);
  const [topicId, setTopicId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const topic = TOPICS.find((t) => t.id === topicId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const chatUrl = `${whatsappUrl}?text=${encodeURIComponent(topic?.message ?? "Hello Swaraanjanam, I need some help.")}`;

  return (
    <div className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6">
      {open && (
        <div
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-label="Help"
          className="flex max-h-[75vh] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl outline-none"
        >
          <div className="flex items-center justify-between gap-2 bg-maroon px-4 py-3 text-cream">
            <div className="flex items-center gap-2">
              {topic && (
                <button type="button" onClick={() => setTopicId(null)} className="rounded p-1 hover:bg-white/10" aria-label="Back to help topics">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </button>
              )}
              <p className="font-semibold">{topic ? topic.label : "How can we help?"}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded p-1 hover:bg-white/10" aria-label="Close help">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-col gap-3 overflow-y-auto p-4">
            {!topic ? (
              <>
                <p className="text-sm text-muted-foreground">Choose a topic for quick answers, or chat with the academy on WhatsApp.</p>
                <ul className="grid grid-cols-2 gap-2">
                  {TOPICS.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => setTopicId(t.id)}
                        className="flex h-full w-full flex-col items-start gap-2 rounded-xl border border-border bg-ivory p-3 text-left text-sm font-medium text-brown transition-colors hover:border-gold hover:bg-gold-soft/40"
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
                  <Button asChild variant="outline" size="sm" className="self-start" onClick={() => setOpen(false)}>
                    <Link href={topic.link.href}>{topic.link.label}</Link>
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">Still need help?</p>
              </>
            )}
            <Button asChild className="bg-[#1f8f4e] text-white hover:bg-[#187a42]">
              <a href={chatUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle data-icon="inline-start" />
                Chat on WhatsApp
                <span className="sr-only"> (opens WhatsApp)</span>
              </a>
            </Button>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close help" : "Need help?"}
        className="flex items-center gap-2 rounded-full bg-maroon px-4 py-3 text-sm font-semibold text-cream shadow-lg transition-transform outline-none hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {open ? <X className="size-5" aria-hidden="true" /> : <MessageCircle className="size-5" aria-hidden="true" />}
        <span className="hidden sm:inline">{open ? "Close" : "Need help?"}</span>
      </button>
    </div>
  );
}
