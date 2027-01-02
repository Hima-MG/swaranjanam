import { ArrowLeft, FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CreditsMeter, nextPaymentText, PackageStatusBadge, PaymentStateBadge } from "@/components/lms/billing-display";
import { PayOnlineButton } from "@/components/lms/student/pay-online-button";
import { UpcomingClasses } from "@/components/lms/student/upcoming-classes";
import { PageHero } from "@/components/shared/page-hero";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/ui/loading-state";
import { Section } from "@/components/ui/section";
import { formatMoney } from "@/lib/format";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { PACKAGE_TYPE_LABELS } from "@/lib/lms/billing";
import { ADVANCE_STATUS_LABELS, CLASS_BLOCK_MESSAGES, BILLING_MODE_LABELS, CLASS_OUTCOME_LABELS, SESSION_CHARGE_LABELS } from "@/lib/lms/class-billing";
import { getOwnClassBilling } from "@/lib/lms/server/class-billing";
import { onlinePaymentsStatus } from "@/lib/payments/razorpay";
import { CLASS_STATUS_LABELS, formatClassTime } from "@/lib/lms/classes";
import { getOwnBilling } from "@/lib/lms/server/billing";
import { listOwnClasses, listOwnClassHistory } from "@/lib/lms/server/classes";
import { requireEnrolledStudent } from "@/lib/lms/server/student-access";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/lms/types";

export const metadata: Metadata = { title: "Packages & payments" };

const PAYMENT_LABEL = { pending: "Awaiting verification", paid: "Received", failed: "Not received", refunded: "Refunded" } as const;

async function StudentBilling() {
  // A suspended student may open this page: paying here is what lifts the suspension.
  // Every reader below derives the student from this session; no ids come from the URL.
  const user = await requireEnrolledStudent("/dashboard/billing", { allowSuspended: true });
  const [billing, upcoming, history, classBilling] = await Promise.all([
    getOwnBilling(user),
    listOwnClasses(user),
    listOwnClassHistory(user),
    getOwnClassBilling(user),
  ]);
  const online = onlinePaymentsStatus();
  const payOnline = online.enabled;
  const { packages, payments, receipts } = billing;
  const upcomingOnly = upcoming.classes.filter((c) => Date.parse(c.endAt) >= upcoming.nowMs && c.status === "scheduled");

  return (
    <div className="flex flex-col gap-10">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-maroon">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to dashboard
      </Link>

      {(classBilling.accounts.length > 0 || classBilling.sessions.length > 0) && (
        <section aria-labelledby="class-billing" className="flex flex-col gap-4">
          <h2 id="class-billing" className="type-h3">My class fees</h2>
          {classBilling.accounts.some((a) => a.suspended) && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              Your access to lessons and class links is paused because an invoice is unpaid after its payment deadline. It is restored automatically once the
              payment is verified. Nothing has been deleted.
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {classBilling.accounts.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 text-sm shadow-soft">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-brown">{a.courseTitle}</h3>
                    {a.learnerCount > 1 && (
                      <p className="text-xs text-brown">
                        Learn Together: {a.learnerNames.join(" & ")}
                        {a.perLearnerRateMinor ? ` · ${formatMoney(a.perLearnerRateMinor)} per person` : ""}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {BILLING_MODE_LABELS[a.mode]}
                      {a.status === "closed" ? " · closed" : ""}
                    </p>
                  </div>
                  {a.suspended && <Badge variant="destructive">Access paused</Badge>}
                </div>
                {a.advance.status !== "not_required" && (
                  <p className="text-brown">
                    Initial enrolment payment{a.advance.amountMinor > 0 ? ` (${formatMoney(a.advance.amountMinor)}, non-refundable)` : ""}:{" "}
                    {ADVANCE_STATUS_LABELS[a.advance.status]}
                  </p>
                )}
                {a.blocked && <p className="text-xs text-destructive">{CLASS_BLOCK_MESSAGES[a.blocked]}</p>}
                {a.advance.status === "awaiting" && payOnline && (
                  <PayOnlineButton mode={online.mode} kind="advance" id={a.id} label={`Pay ${formatMoney(a.advance.amountMinor)} for your first class`} />
                )}
                <p className="text-xs text-muted-foreground">
                  {a.mode === "batch"
                    ? "Invoiced at the end of each calendar month for the classes actually held (attended and missed classes count; classes cancelled by the academy do not)."
                    : "Invoiced at the end of each calendar month for the sessions held. A session you cancel is still billed and you receive its recording; a session the academy cancels is not billed."}{" "}
                  Your initial payment is deducted on the invoice that lists your first {a.mode === "batch" ? "class" : "session"}. Pay within 3 days of the
                  invoice date.
                </p>
              </li>
            ))}
          </ul>

          {classBilling.uninvoiced.map((u) => (
            <p key={`${u.courseTitle}-${u.mode}`} className="text-sm text-muted-foreground">
              {u.courseTitle}: {u.count} {u.mode === "batch" ? `class${u.count === 1 ? "" : "es"}` : `session${u.count === 1 ? "" : "s"}`} so far,{" "}
              {formatMoney(u.amountMinor)} — on your next monthly invoice (last day of the month).
            </p>
          ))}

          {classBilling.invoices.length > 0 && (
            <ul className="flex flex-col gap-3">
              {classBilling.invoices.map((i) => (
                <li key={i.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 text-sm shadow-soft">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-brown">
                      {i.courseTitle} — {i.label}
                    </span>
                    <span className="flex items-center gap-2">
                      {i.summary.balanceMinor > 0 && i.dueState === "overdue" && <Badge variant="destructive">Overdue</Badge>}
                      {i.summary.balanceMinor > 0 && i.dueState === "grace" && <Badge variant="outline">Grace period</Badge>}
                      {i.kind !== "month" && <Badge variant="secondary">Earlier billing</Badge>}
                      <Badge variant={i.summary.state === "paid" ? "gold" : i.summary.state === "partial" ? "outline" : "secondary"}>
                        {i.summary.state === "paid" ? "Paid" : i.summary.state === "partial" ? "Partly paid" : "Unpaid"}
                      </Badge>
                    </span>
                  </div>
                  {i.invoiceDate && <p className="text-xs text-muted-foreground">Invoice date {formatDate(i.invoiceDate)}</p>}
                  {i.learnerCount > 1 && (
                    <p className="text-xs text-brown">
                      Learn Together: {i.learnerNames.join(" & ")}
                      {i.perLearnerRateMinor ? ` · ${formatMoney(i.perLearnerRateMinor)} per person × ${i.learnerCount} = ${formatMoney(i.perLearnerRateMinor * i.learnerCount)} per session` : ""}
                    </p>
                  )}
                  <ul className="text-muted-foreground">
                    {i.lines.map((l) => (
                      <li key={l.classId}>
                        {l.date} · {l.title} · {CLASS_OUTCOME_LABELS[l.outcome]} · {formatMoney(l.rateMinor)}
                        {l.coveredByInitialPayment ? " · paid by your initial enrolment payment" : ""}
                      </li>
                    ))}
                  </ul>
                  <p className="text-brown">
                    {i.lines.length} session{i.lines.length === 1 ? "" : "s"}: {formatMoney(i.subtotalMinor)}
                    {i.advanceAppliedMinor > 0 ? ` − ${formatMoney(i.advanceAppliedMinor)} initial enrolment payment` : ""}
                    {i.summary.creditsMinor > 0 || i.summary.debitsMinor > 0 ? " (with adjustments)" : ""} · total {formatMoney(i.summary.totalDueMinor)} · paid {formatMoney(i.summary.paidMinor)} ·{" "}
                    <span className="font-semibold">balance {formatMoney(Math.max(i.summary.balanceMinor, 0))}</span>
                  </p>
                  {i.summary.balanceMinor > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {i.kind === "legacy_monthly"
                        ? `Due ${formatDate(i.dueAt)} · please pay by ${formatDateTime(i.deadlineAt)} (IST) to avoid a pause in access.`
                        : `Pay by ${formatDateTime(i.deadlineAt)} (IST). Unpaid after that, class links and lessons pause until the payment is verified.`}
                    </p>
                  )}
                  {i.summary.pendingMinor > 0 && <p className="text-xs text-muted-foreground">{formatMoney(i.summary.pendingMinor)} awaiting verification</p>}
                  {i.summary.balanceMinor > 0 && payOnline && <PayOnlineButton mode={online.mode} kind="invoice" id={i.id} label={`Pay ${formatMoney(i.summary.balanceMinor)}`} />}
                </li>
              ))}
            </ul>
          )}

          {classBilling.sessions.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="font-semibold text-brown">Individual sessions paid separately (earlier method)</h3>
              <ul className="divide-y divide-border rounded-2xl border border-border bg-card text-sm shadow-soft">
                {classBilling.sessions.map((s) => (
                  <li key={s.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      <span className="font-medium text-brown">
                        {s.date} {s.startTime} IST · {s.title}
                      </span>
                      {s.cancelKind && <span className="block text-xs text-muted-foreground">Cancelled</span>}
                    </span>
                    <span className="flex flex-col items-start gap-2 sm:items-end">
                      <span className="flex items-center gap-2">
                        <Badge variant={s.status === "paid" ? "gold" : s.status === "due" ? "outline" : "secondary"}>{SESSION_CHARGE_LABELS[s.status]}</Badge>
                        <span className="font-semibold text-brown">{s.status === "no_charge" ? "₹0" : formatMoney(s.amountMinor)}</span>
                      </span>
                      {s.status === "due" && payOnline && <PayOnlineButton mode={online.mode} kind="session" id={s.id} label={`Pay ${formatMoney(s.amountMinor)}`} />}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                These sessions were scheduled before monthly invoicing and are paid one at a time; they never appear on a monthly invoice. A session you cancel stays payable (you receive its recording); a session the academy cancels is not charged.
              </p>
            </div>
          )}
          {!payOnline && <p className="text-xs text-muted-foreground">To pay, contact the academy. Payments appear here once the academy has verified them.</p>}
        </section>
      )}

      {packages.length > 0 && (
      <section aria-labelledby="packages" className="flex flex-col gap-4">
        <h2 id="packages" className="type-h3">My packages (prepaid)</h2>
        {packages.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">
            No packages yet. Your teacher sets up your class package when you enrol.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {packages.map((p) => {
              const next = nextPaymentText(p.next, p.currency);
              return (
                <li key={p.id} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-brown">{p.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        {PACKAGE_TYPE_LABELS[p.type]}
                        {p.type === "pair" ? ` · ${p.learnerNames.join(" + ")}` : ""}
                        {" · "}
                        {p.sessionsIncluded} session{p.sessionsIncluded === 1 ? "" : "s"} of {p.sessionMinutes} minutes
                        {p.durationWeeks ? ` over ${p.durationWeeks} weeks` : ""}
                      </p>
                    </div>
                    <span className="flex flex-wrap gap-2">
                      <PackageStatusBadge status={p.status} />
                      <PaymentStateBadge state={p.summary.paymentState} />
                    </span>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Package price</p>
                      <p className="font-semibold text-brown">{formatMoney(p.priceMinor, p.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Paid</p>
                      <p className="font-semibold text-brown">{formatMoney(p.summary.netPaidMinor, p.currency)}</p>
                      {p.summary.pendingMinor > 0 && (
                        <p className="text-xs text-muted-foreground">{formatMoney(p.summary.pendingMinor, p.currency)} awaiting verification</p>
                      )}
                      {p.summary.balanceMinor > 0 && (
                        <p className="text-xs font-semibold text-maroon">{formatMoney(p.summary.balanceMinor, p.currency)} still to pay</p>
                      )}
                    </div>
                    <CreditsMeter used={p.summary.creditsUsed} total={p.summary.creditsTotal} label={`${p.title} classes used`} />
                  </div>
                  {p.sessionsCarriedForward > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {p.sessionsCarriedForward} class{p.sessionsCarriedForward === 1 ? " was" : "es were"} cancelled by the academy and carried forward — you
                      still get every class you paid for.
                    </p>
                  )}
                  {next && <p className="text-sm text-brown">{next}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      <section aria-labelledby="payments" className="flex flex-col gap-4">
        <h2 id="payments" className="type-h3">My payments</h2>
        {payments.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">No payments recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0">
                  <span className="font-semibold text-brown">{formatMoney(p.amountMinor, p.currency)}</span>
                  <span className="text-muted-foreground">
                    {" "}· {formatDate(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? "Other"}
                    {p.referenceMasked ? ` · Ref ${p.referenceMasked}` : ""}
                  </span>
                  {(p.forLabel ?? p.packageTitle) && <span className="block text-xs text-muted-foreground">{p.forLabel ?? p.packageTitle}</span>}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant={p.status === "paid" && p.verified ? "gold" : p.status === "pending" ? "outline" : "secondary"}>
                    {p.status === "paid" && !p.verified ? "Awaiting verification" : PAYMENT_LABEL[p.status]}
                  </Badge>
                  {p.receiptId && (
                    <Link href={`/receipts/${p.receiptId}`} className="text-xs font-semibold text-maroon hover:underline">
                      Receipt
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="receipts" className="flex flex-col gap-4">
        <h2 id="receipts" className="type-h3">My receipts</h2>
        {receipts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">
            Receipts appear here once your teacher has verified a payment.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
            {receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold text-brown">{r.number}</span>
                  <span className="text-muted-foreground">
                    {" "}· {r.title} · {formatMoney(r.amountMinor, r.currency)} · {formatDate(r.paidAt ?? r.issuedAt)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {r.status === "refunded" && <Badge variant="secondary">Refunded</Badge>}
                  <Link href={`/receipts/${r.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-maroon hover:underline">
                    <FileText className="size-3.5" aria-hidden="true" />
                    View / save as PDF
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="classes" className="flex flex-col gap-4">
        <h2 id="classes" className="type-h3">My classes</h2>
        <UpcomingClasses classes={upcomingOnly} serverNow={upcoming.nowMs} />
        <h3 className="mt-2 font-semibold text-brown">Past classes</h3>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No past classes yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
            {history.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0">
                  <span className="font-medium text-brown">{c.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatClassTime(c.startAt, c.endAt)}
                    {c.packageLinked ? " · package class" : ""}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant={c.status === "completed" ? "maroon" : "secondary"}>
                    {c.status === "scheduled" ? "Awaiting outcome" : CLASS_STATUS_LABELS[c.status]}
                  </Badge>
                  {c.attendance && <Badge variant="outline">{c.attendance === "attended" ? "Attended" : "Absent (counted as a class)"}</Badge>}
                  {c.status === "cancelled" && c.packageLinked && <span className="text-xs text-muted-foreground">Carried forward</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function StudentBillingPage() {
  return (
    <>
      <PageHero eyebrow="Student dashboard" title="Packages & payments" description="Your class packages, payments, receipts and class history." />
      <Section spacing="sm">
        <Suspense fallback={<LoadingState label="Loading your packages…" />}>
          <StudentBilling />
        </Suspense>
      </Section>
    </>
  );
}
