import { z } from "zod";

import { monthlyPlans } from "@/domain/public-site/offers";

import { SERVICE_PAYMENT_EVENTS, ServicePaymentError, type PaymentMode } from "./policy";

/**
 * Monthly plans billed by an automatic card subscription. Prices come from the
 * public price list so the amount charged can never drift from what is published.
 */
export const SUBSCRIPTION_PLANS = ["ESSENTIALS", "GROWTH", "PRO"] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

const planByName = (name: string) => {
  const plan = monthlyPlans.find(candidate => candidate.name.toUpperCase() === name);
  if (!plan) throw new Error(`Monthly plan ${name} is missing from the public price list.`);
  return plan;
};
export const planMonthlyCents = (plan: SubscriptionPlan) => planByName(plan).price * 100;
export const planLabel = (plan: string) => (SUBSCRIPTION_PLANS as readonly string[]).includes(plan) ? `${planByName(plan).name} monthly plan` : "Monthly plan";

/** The extra Stripe messages a subscription needs, on top of the one-time payment set. */
export const SUBSCRIPTION_EVENTS = ["invoice.paid", "invoice.payment_failed", "customer.subscription.updated", "customer.subscription.deleted"] as const;
export const isSubscriptionEvent = (type: string) => (SUBSCRIPTION_EVENTS as readonly string[]).includes(type);

/**
 * Every message type the Stripe webhook must send, exactly. Monthly billing is a
 * separate switch, so one-time payments are unaffected until it is turned on.
 */
export const expectedWebhookEvents = (subscriptions: boolean): readonly string[] =>
  subscriptions ? [...SERVICE_PAYMENT_EVENTS, ...SUBSCRIPTION_EVENTS] : SERVICE_PAYMENT_EVENTS;

const reference = z.string().trim().min(3).max(200);
export const subscriptionInput = z.object({
  clientId: z.uuid(), websiteId: z.uuid(),
  plan: z.enum(SUBSCRIPTION_PLANS),
  scopeReference: reference,
  scopeSha256: z.string().regex(/^[a-f0-9]{64}$/),
  termsVersion: reference,
  signedAt: z.iso.datetime(),
  customerEmail: z.email().max(254),
}).superRefine((value, context) => {
  if (new Date(value.signedAt).getTime() > Date.now()) context.addIssue({ code: "custom", message: "Signature date cannot be in the future." });
});

export const SUBSCRIPTION_STATES = ["PENDING", "ACTIVE", "PAST_DUE", "CANCELED", "REVIEW"] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];

/** What the app reads from a Stripe subscription. Nothing else is kept. */
export type SubscriptionSnapshot = {
  id: string; livemode: boolean; status: string; customerId: string;
  metadata: Record<string, string> | null;
  cancelAtPeriodEnd: boolean;
  /** One entry per subscription item. A plan has exactly one. */
  items: Array<{ currency: string; unitAmount: number | null; interval: string | null; intervalCount: number | null; quantity: number | null; currentPeriodEnd: number | null }>;
};

export type SubscriptionMatch = { id: string; paymentMode: PaymentMode; monthlyCents: number; customerId: string | null; subscriptionId: string | null };

export function subscriptionState(status: string): SubscriptionState {
  if (status === "active" || status === "trialing") return "ACTIVE";
  if (status === "past_due" || status === "unpaid") return "PAST_DUE";
  if (status === "canceled" || status === "incomplete_expired") return "CANCELED";
  if (status === "incomplete") return "PENDING";
  // "paused" or anything Stripe adds later needs a person to look at it.
  return "REVIEW";
}

/**
 * Confirm a Stripe subscription is the one this record set up: same mode,
 * customer and record, and exactly one monthly item at the agreed price.
 */
export function verifySubscription(record: SubscriptionMatch, snapshot: SubscriptionSnapshot) {
  const [item] = snapshot.items;
  if (
    snapshot.livemode !== (record.paymentMode === "live") ||
    (snapshot.metadata?.service_payment_mode ?? "test") !== record.paymentMode ||
    snapshot.metadata?.service_subscription_id !== record.id ||
    (record.subscriptionId !== null && record.subscriptionId !== snapshot.id) ||
    !record.customerId || snapshot.customerId !== record.customerId ||
    snapshot.items.length !== 1 || item.currency !== "usd" || item.unitAmount !== record.monthlyCents ||
    item.interval !== "month" || item.intervalCount !== 1 || item.quantity !== 1
  ) throw new ServicePaymentError("Stripe subscription does not match the recorded monthly plan.");
  return { state: subscriptionState(snapshot.status), currentPeriodEnd: item.currentPeriodEnd ? new Date(item.currentPeriodEnd * 1000) : null, cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd };
}

const STATE_LABELS: Record<string, string> = {
  PENDING: "Waiting for the customer's card",
  ACTIVE: "Active, charged monthly",
  PAST_DUE: "Last charge failed",
  CANCELED: "Cancelled",
  REVIEW: "Needs your review",
};
export const subscriptionStateLabel = (state: string) => STATE_LABELS[state] ?? "Unknown";
