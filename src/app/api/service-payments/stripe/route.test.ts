import Stripe from "stripe";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const { processEvent, processPlanEvent, notify } = vi.hoisted(() => ({ processEvent: vi.fn(), processPlanEvent: vi.fn(), notify: vi.fn() }));
vi.mock("@/server/service-payments", () => ({ processServicePaymentEvent: processEvent }));
vi.mock("@/server/service-subscriptions", async () => {
  const event = (e: { type: string; sessionMode?: string }) => e.type.startsWith("customer.subscription.") || e.type.startsWith("invoice.") || (e.type.startsWith("checkout.session.") && e.sessionMode === "subscription");
  return { processServiceSubscriptionEvent: processPlanEvent, isServiceSubscriptionEvent: event };
});
vi.mock("@/server/email", () => ({ notifyOwnerLater: notify }));
import { POST } from "./route";
import { livePaymentEnvironment } from "@/domain/payments/test-fixtures";
const stripe = new Stripe("sk_test_fixture"), secret = "whsec_fixture";
function request(overrides = {}, tamper = false) {
  const body = JSON.stringify({ id: "evt_fixture", type: "checkout.session.completed", livemode: false, data: { object: { id: "cs_test_fixture", metadata: { service_payment_id: "payment" } } }, ...overrides });
  const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret });
  return new Request("http://localhost/api/service-payments/stripe", { method: "POST", headers: { "stripe-signature": signature }, body: tamper ? `${body} ` : body });
}
describe("Service payment webhook HTTP boundary", () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries({ APP_ENV: "local", VERCEL_ENV: "development", SERVICE_PAYMENTS_MODE: "test", STRIPE_SERVICE_SECRET_KEY: "sk_test_fixture", STRIPE_SERVICE_WEBHOOK_SECRET: secret, STRIPE_SERVICE_ACCOUNT_ID: "acct_fixture", SERVICE_PAYMENTS_WORKSPACE_ID: "10000000-0000-4000-8000-000000000001", SERVICE_PAYMENTS_BASE_URL: "http://localhost:3000" })) vi.stubEnv(key, value);
    processEvent.mockReset(); processEvent.mockResolvedValue("RECONCILED");
    processPlanEvent.mockReset(); processPlanEvent.mockResolvedValue("RECONCILED"); notify.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());
  it("fails closed when disabled", async () => {
    vi.stubEnv("SERVICE_PAYMENTS_MODE", "disabled"); expect((await POST(request())).status).toBe(503); expect(processEvent).not.toHaveBeenCalled();
  });
  it("rejects missing signature, changed body, live events and wrong merchant", async () => {
    expect((await POST(new Request("http://localhost", { method: "POST", body: "{}" }))).status).toBe(400);
    expect((await POST(request({}, true))).status).toBe(400);
    expect((await POST(request({ livemode: true }))).status).toBe(400);
    expect((await POST(request({ account: "acct_other" }))).status).toBe(400);
    expect(processEvent).not.toHaveBeenCalled();
  });
  it("caps raw payload size before verification", async () => {
    const req = new Request("http://localhost", { method: "POST", headers: { "stripe-signature": "invalid" }, body: "a".repeat(262145) });
    expect((await POST(req)).status).toBe(413); expect(processEvent).not.toHaveBeenCalled();
  });
  it("acknowledges only after durable processing and retries outages without leaking details", async () => {
    expect((await POST(request())).status).toBe(200);
    expect(processEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "evt_fixture", objectId: "cs_test_fixture" }), expect.any(Object));
    processEvent.mockRejectedValue(new Error("synthetic private provider error"));
    const response = await POST(request()); expect(response.status).toBe(503); expect(await response.text()).not.toContain("private provider");
  });
  it("separates signed test/live webhook delivery before any business processing", async () => {
    for (const key of ["STRIPE_SERVICE_SECRET_KEY", "STRIPE_SERVICE_WEBHOOK_SECRET", "STRIPE_SERVICE_ACCOUNT_ID"]) vi.stubEnv(key, "");
    for (const [key, value] of Object.entries(livePaymentEnvironment())) vi.stubEnv(key, value!);
    expect((await POST(request())).status).toBe(400); // Correctly signed with the other mode's secret.
    const payload = (livemode: boolean) => JSON.stringify({ id: "evt_live_fixture", type: "checkout.session.completed", livemode, data: { object: { id: "cs_live_fixture" } } });
    function signed(livemode: boolean) { const body = payload(livemode); return new Request("https://payments.example.com/api/service-payments/stripe", { method: "POST", body, headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret: "whsec_livefixture" }) } }); }
    expect((await POST(signed(false))).status).toBe(400);
    expect(processEvent).not.toHaveBeenCalled();
    expect((await POST(signed(true))).status).toBe(200);
    expect(processEvent).toHaveBeenCalledWith(expect.objectContaining({ livemode: true }), expect.objectContaining({ configuration: expect.objectContaining({ mode: "live" }) }));
  });
  const planMessage = { type: "invoice.payment_failed", data: { object: { id: "in_fixture", parent: { subscription_details: { subscription: "sub_fixture", metadata: { service_subscription_id: "record" } } } } } };
  it("keeps monthly plan messages out of monthly billing until it is switched on", async () => {
    expect((await POST(request(planMessage))).status).toBe(200);
    expect(processPlanEvent).not.toHaveBeenCalled(); expect(processEvent).toHaveBeenCalledTimes(1);
  });
  it("routes monthly plan messages to monthly billing and emails the owner about a failed charge", async () => {
    vi.stubEnv("SERVICE_SUBSCRIPTIONS_ENABLED", "true");
    expect((await POST(request({ data: { object: { id: "cs_test_plan", mode: "subscription", subscription: "sub_fixture", metadata: { service_subscription_id: "record" } } } }))).status).toBe(200);
    expect(processPlanEvent).toHaveBeenCalledWith(expect.objectContaining({ subscriptionRecordId: "record", subscriptionId: "sub_fixture" }), expect.any(Object));
    expect(processEvent).not.toHaveBeenCalled(); expect(notify).not.toHaveBeenCalled();
    processPlanEvent.mockResolvedValue("PAYMENT_FAILED");
    expect((await POST(request(planMessage))).status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1); expect(notify.mock.calls[0][0]).toContain("monthly plan payment failed");
    // One-time payments still take the original path.
    expect((await POST(request())).status).toBe(200); expect(processEvent).toHaveBeenCalledTimes(1);
    processPlanEvent.mockRejectedValue(new Error("synthetic private outage"));
    const response = await POST(request(planMessage)); expect(response.status).toBe(503); expect(await response.text()).not.toContain("private");
  });
  it("emails the owner when a refund or dispute matches no one-time payment", async () => {
    processEvent.mockResolvedValue("UNMATCHED_REVIEW");
    expect((await POST(request({ type: "charge.refunded", data: { object: { id: "ch_fixture" } } }))).status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1);
    expect((await POST(request({ type: "checkout.session.expired" }))).status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
