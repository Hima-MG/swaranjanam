// Payment ↔ billing reconciliation for every student in every batch.
//
//   npm run reconcile:payments              dry run: reads only, prints the report
//   npm run reconcile:payments -- --apply   writes the corrections listed in the dry run
//
// Evidence used: verified payment records (server-verified Razorpay or
// academy-verified offline payments) and, for open Razorpay orders, the
// payments Razorpay itself reports (read-only API lookup). Nothing is marked
// paid without such evidence, and no payment record is ever created here
// except a payment Razorpay reports as CAPTURED on one of our own orders,
// which is recorded through the normal idempotent gateway processor.
// Credentials come from .env.local (FIREBASE_ADMIN_*, RAZORPAY_*).
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), false, { info: () => {}, error: console.error });
const apply = process.argv.includes("--apply");

const { col } = await import("@/lib/lms/server/db");
const { syncPaidRegistrationToBatchAccount } = await import("@/lib/lms/server/batches");
const { processVerifiedGatewayPayment } = await import("@/lib/lms/server/gateway");
const { fetchOrderPayments, readRazorpayConfig } = await import("@/lib/payments/razorpay");

const all = async (name) => (await col(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const [registrations, payments, orders, accounts, members] = await Promise.all(["registrations", "payments", "gatewayOrders", "billingAccounts", "batchMembers"].map(all));
const paymentById = new Map(payments.map((p) => [p.id, p]));
const rupees = (minor) => `₹${(Number(minor) / 100).toFixed(2)}`;

const students = new Set([...registrations, ...accounts, ...members, ...payments].map((x) => x.studentId).filter(Boolean));
const activeMembers = members.filter((m) => m.status === "active");
console.log(`Payment reconciliation — ${apply ? "APPLY" : "DRY RUN (nothing is written)"}`);
console.log(`Students: ${students.size} · active batch members: ${activeMembers.length} · registrations: ${registrations.length} · payments: ${payments.length} · Razorpay orders: ${orders.length} · billing accounts: ${accounts.length}\n`);

const corrections = [];
const review = [];

// 1. Verified registration payment not applied to the student's batch account ("Awaiting payment" on the roster).
for (const reg of registrations.filter((r) => r.status === "paid")) {
  const result = await syncPaidRegistrationToBatchAccount(reg.id, { apply });
  if (result.outcome !== "skipped") corrections.push({ kind: "first-class payment applied", ...result });
  else if (!/already placed|not in a batch|not a regular batch/.test(result.reason)) review.push({ kind: "paid registration not synced", id: reg.id, studentId: reg.studentId, reason: result.reason });
}

// 2. Registration still awaiting payment although a verified payment for it exists.
for (const reg of registrations.filter((r) => r.status === "pending_payment")) {
  const paid = payments.filter((p) => p.registrationId === reg.id && p.verified === true && p.status === "paid");
  if (paid.length) review.push({ kind: "registration pending but verified payment exists", id: reg.id, studentId: reg.studentId, payments: paid.map((p) => p.id) });
}

// 3. Open Razorpay orders: any payment Razorpay captured that never reached us (lost callback / webhook).
let config = null;
try {
  config = readRazorpayConfig();
} catch (error) {
  console.log(`Razorpay lookup skipped: ${error.message}`);
}
if (config) {
  for (const order of orders.filter((o) => o.status === "created" && (o.mode ?? "test") === config.mode)) {
    let found;
    try {
      found = await fetchOrderPayments(config, order.id);
    } catch (error) {
      review.push({ kind: "Razorpay lookup failed — order not checked", orderId: order.id, target: order.targetKey, error: error.message });
      continue;
    }
    for (const p of found.filter((x) => x.order_id === order.id && x.status === "captured")) {
      if (paymentById.has(`rzp_${p.id}`)) continue;
      const item = { kind: "captured on Razorpay, not recorded", orderId: order.id, paymentId: p.id, amount: rupees(p.amount), target: order.targetKey };
      if (apply) {
        const r = await processVerifiedGatewayPayment({ orderId: order.id, paymentId: p.id, amountMinor: p.amount, currency: p.currency, status: p.status, via: "recovery" });
        item.result = r.outcome === "recorded" && r.needsReview ? `recorded, needs review: ${r.needsReview}` : r.outcome;
      }
      corrections.push(item);
    }
  }
}

// 4. Information: payments flagged for review, and accounts still awaiting with no payment evidence.
for (const p of payments.filter((x) => x.needsReview)) review.push({ kind: "payment flagged for review", id: p.id, studentId: p.studentId, note: p.notes });
const fixed = new Set(corrections.map((c) => c.accountId).filter(Boolean));
const stillAwaiting = accounts.filter((a) => a.status === "active" && a.advance?.status === "awaiting" && !fixed.has(a.id));

console.log(`Corrections ${apply ? "applied" : "to apply"}: ${corrections.length}`);
for (const c of corrections) console.log(" ", JSON.stringify(c));
console.log(`\nNeeds a person to review: ${review.length}`);
for (const r of review) console.log(" ", JSON.stringify(r));
console.log(`\nStill awaiting the first-class payment (no verified payment found — left unchanged): ${stillAwaiting.length}`);
for (const a of stillAwaiting) console.log(`  ${a.id} (batch ${a.batchId ?? "—"}, ${rupees(a.advance.amountMinor)})`);
process.exit(0);
