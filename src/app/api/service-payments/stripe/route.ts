import { notifyOwnerLater } from "@/server/email";
import { paymentConfiguration, paymentConfigurationProblem } from "@/domain/payments/policy";
import { parsePaymentEvent, StripeServicePayments } from "@/domain/payments/stripe";
import { processServicePaymentEvent } from "@/server/service-payments";
import { isServiceSubscriptionEvent, processServiceSubscriptionEvent } from "@/server/service-subscriptions";

export const runtime = "nodejs";
export async function POST(request: Request) {
  let config;
  try { config = paymentConfiguration(); } catch {
    // A selected mode that cannot start is a setup fault; name the rule, never a value.
    const problem = paymentConfigurationProblem();
    if (problem) console.error("service_payment_configuration_invalid", { problem });
    return Response.json({ error: "Service payments unavailable" }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature || !request.body) return Response.json({ error: "Signature required" }, { status: 400 });
  const limit = 262144;
  if (Number(request.headers.get("content-length")) > limit) return new Response(null, { status: 413 });
  const chunks: Uint8Array[] = []; let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); return new Response(null, { status: 413 }); }
    chunks.push(value);
  }
  const provider = new StripeServicePayments(config);
  let event;
  try { event = parsePaymentEvent(provider.stripe, Buffer.concat(chunks).toString("utf8"), signature, config.webhookSecret); }
  catch { return Response.json({ error: "Invalid signature or event" }, { status: 400 }); }
  if (event.livemode !== (config.mode === "live") || (event.account && event.account !== config.accountId)) return Response.json({ error: "Wrong payment mode or account" }, { status: 400 });
  try {
    // Monthly plan messages are handled only while monthly billing is switched on;
    // otherwise they fall through and are recorded as ignored.
    if (config.subscriptionsEnabled && isServiceSubscriptionEvent(event)) {
      const outcome = await processServiceSubscriptionEvent(event, { configuration: config, provider });
      if (outcome === "PAYMENT_FAILED") notifyOwnerLater(
        "A monthly plan payment failed",
        "Stripe could not charge a customer's card for their monthly plan and will retry. Open Service orders in the app to see which plan is affected.",
      );
      return Response.json({ received: true });
    }
    const outcome = await processServicePaymentEvent(event, { configuration: config, provider });
    if (outcome === "UNMATCHED_REVIEW" && (event.type === "charge.refunded" || event.type === "charge.dispute.created")) notifyOwnerLater(
      "A refund or dispute needs review",
      "Stripe reported a refund or dispute that does not match a one-time payment in the app. It may belong to a monthly plan. Review it in Stripe.",
    );
    return Response.json({ received: true });
  } catch (error) {
    // No raw payment, email, credential, or provider error details in responses/logs.
    console.error("service_payment_event_failed", { eventId: event.id, type: event.type, name: error instanceof Error ? error.name : typeof error });
    notifyOwnerLater(
      "A Stripe payment event needs review",
      "Virelantic could not process a payment event from Stripe. Stripe will retry it. If this repeats, open Service orders in the app and review the payment.",
    );
    return Response.json({ error: "Reconciliation pending; retry delivery" }, { status: 503 });
  }
}
