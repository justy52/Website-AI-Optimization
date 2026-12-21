import { describe, expect, it } from "vitest";
import { monthlyPlans } from "@/domain/public-site/offers";
import { paymentConfiguration, SERVICE_PAYMENT_EVENTS } from "./policy";
import { livePaymentEnvironment } from "./test-fixtures";
import { expectedWebhookEvents, isSubscriptionEvent, planLabel, planMonthlyCents, subscriptionInput, subscriptionState, SUBSCRIPTION_PLANS, verifySubscription, type SubscriptionSnapshot } from "./subscriptions";

const record = { id: "10000000-0000-4000-8000-000000000009", paymentMode: "test" as const, monthlyCents: 125000, customerId: "cus_fixture", subscriptionId: null };
const snapshot = (overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({ id: "sub_fixture", livemode: false, status: "active", customerId: "cus_fixture", metadata: { service_subscription_id: record.id, service_payment_mode: "test" }, cancelAtPeriodEnd: false, items: [{ currency: "usd", unitAmount: 125000, interval: "month", intervalCount: 1, quantity: 1, currentPeriodEnd: 1800000000 }], ...overrides });

describe("Monthly plan rules", () => {
  it("charges exactly the published monthly prices", () => {
    expect(SUBSCRIPTION_PLANS.map(planMonthlyCents)).toEqual([75000, 125000, 200000]);
    expect(monthlyPlans.map(plan => plan.name.toUpperCase())).toEqual([...SUBSCRIPTION_PLANS]);
    expect(planLabel("GROWTH")).toBe("Growth monthly plan"); expect(planLabel("OTHER")).toBe("Monthly plan");
  });
  it("adds four messages to the webhook only when monthly billing is on", () => {
    expect(expectedWebhookEvents(false)).toEqual(SERVICE_PAYMENT_EVENTS);
    expect(expectedWebhookEvents(true)).toHaveLength(SERVICE_PAYMENT_EVENTS.length + 4);
    expect(isSubscriptionEvent("invoice.paid")).toBe(true); expect(isSubscriptionEvent("charge.refunded")).toBe(false);
  });
  it("keeps monthly billing off unless the switch is exactly true and uses the plan terms version when set", () => {
    expect(paymentConfiguration(livePaymentEnvironment()).subscriptionsEnabled).toBe(false);
    expect(paymentConfiguration(livePaymentEnvironment({ SERVICE_SUBSCRIPTIONS_ENABLED: "TRUE" })).subscriptionsEnabled).toBe(false);
    const base = paymentConfiguration(livePaymentEnvironment({ SERVICE_SUBSCRIPTIONS_ENABLED: "true" }));
    expect(base.subscriptionsEnabled).toBe(true); expect(base.subscriptionTermsVersion).toBe(base.live!.termsVersion);
    expect(paymentConfiguration(livePaymentEnvironment({ SERVICE_SUBSCRIPTIONS_LIVE_TERMS_VERSION: "monthly-plan-terms-2026-12" })).subscriptionTermsVersion).toBe("monthly-plan-terms-2026-12");
    expect(() => paymentConfiguration(livePaymentEnvironment({ SERVICE_SUBSCRIPTIONS_LIVE_TERMS_VERSION: "x" }))).toThrow();
    const blank = paymentConfiguration(livePaymentEnvironment({ SERVICE_SUBSCRIPTIONS_LIVE_TERMS_VERSION: " " }));
    expect(blank.subscriptionTermsVersion).toBe(blank.live!.termsVersion);
  });
  it("accepts only known plans and a past signature date", () => {
    const input = { clientId: record.id, websiteId: record.id, plan: "PRO", scopeReference: "Signed plan", scopeSha256: "a".repeat(64), termsVersion: "terms-v1", signedAt: "2026-01-01T00:00:00.000Z", customerEmail: "fixture@example.com" };
    expect(subscriptionInput.safeParse(input).success).toBe(true);
    expect(subscriptionInput.safeParse({ ...input, plan: "ENTERPRISE" }).success).toBe(false);
    expect(subscriptionInput.safeParse({ ...input, signedAt: "2999-01-01T00:00:00.000Z" }).success).toBe(false);
    expect(subscriptionInput.safeParse({ ...input, monthlyCents: 1 }).data).not.toHaveProperty("monthlyCents");
  });
  it("maps Stripe statuses, sending unknown ones to review", () => {
    expect(["active", "trialing", "past_due", "unpaid", "canceled", "incomplete_expired", "incomplete", "paused", "new_status"].map(subscriptionState)).toEqual(["ACTIVE", "ACTIVE", "PAST_DUE", "PAST_DUE", "CANCELED", "CANCELED", "PENDING", "REVIEW", "REVIEW"]);
  });
  it("verifies the subscription against the recorded plan", () => {
    expect(verifySubscription(record, snapshot())).toEqual({ state: "ACTIVE", currentPeriodEnd: new Date(1800000000000), cancelAtPeriodEnd: false });
    const item = snapshot().items[0];
    for (const wrong of [
      { livemode: true }, { customerId: "cus_other" }, { metadata: null }, { metadata: { service_subscription_id: "other", service_payment_mode: "test" } },
      { metadata: { service_subscription_id: record.id, service_payment_mode: "live" } }, { items: [] }, { items: [item, item] },
      { items: [{ ...item, unitAmount: 75000 }] }, { items: [{ ...item, currency: "eur" }] }, { items: [{ ...item, interval: "year" }] }, { items: [{ ...item, intervalCount: 3 }] }, { items: [{ ...item, quantity: 2 }] },
    ] as Array<Partial<SubscriptionSnapshot>>) expect(() => verifySubscription(record, snapshot(wrong)), JSON.stringify(wrong)).toThrow("does not match");
    expect(() => verifySubscription({ ...record, subscriptionId: "sub_other" }, snapshot())).toThrow("does not match");
    expect(() => verifySubscription({ ...record, customerId: null }, snapshot())).toThrow("does not match");
  });
});
