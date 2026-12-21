import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import * as schema from "@/db/schema";
import type { WorkspaceContext } from "@/domain/tenancy/context";
import { paymentConfiguration } from "@/domain/payments/policy";
import type { PaymentEvent, ServiceSubscriptionProvider, SubscriptionCheckoutRequest, SubscriptionSession } from "@/domain/payments/stripe";
import type { SubscriptionSnapshot } from "@/domain/payments/subscriptions";
import { cancelServiceSubscription, createServiceSubscription, isServiceSubscriptionEvent, listServiceSubscriptions, prepareSubscriptionCheckout, processServiceSubscriptionEvent, reconcileServiceSubscription } from "./service-subscriptions";
import { exportWorkspace } from "./workspace-export";

describe.sequential("Monthly plans with isolated Postgres and non-bypass RLS", () => {
  let pg: PGlite, database: Db, c: WorkspaceContext, clientId: string, websiteId: string;
  let config: ReturnType<typeof paymentConfiguration>, provider: ServiceSubscriptionProvider;
  let sessions: Map<string, SubscriptionSession>, subscriptions: Map<string, SubscriptionSnapshot>, requests: SubscriptionCheckoutRequest[];
  const dependencies = () => ({ database, configuration: config, provider });
  const environment = (workspaceId: string, extra: Record<string, string> = {}) => ({ SERVICE_PAYMENTS_MODE: "test", STRIPE_SERVICE_SECRET_KEY: "sk_test_fixture", STRIPE_SERVICE_WEBHOOK_SECRET: "whsec_fixture", STRIPE_SERVICE_ACCOUNT_ID: "acct_fixture", SERVICE_PAYMENTS_WORKSPACE_ID: workspaceId, SERVICE_PAYMENTS_BASE_URL: "http://localhost:3000", SERVICE_SUBSCRIPTIONS_ENABLED: "true", ...extra });
  beforeAll(async () => {
    pg = new PGlite();
    await pg.exec("CREATE ROLE virelantic_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT");
    for (const file of readdirSync("drizzle").filter(f => /^\d+.*\.sql$/.test(f)).sort()) await pg.exec(readFileSync(`drizzle/${file}`, "utf8"));
    database = drizzle(pg, { schema }) as unknown as Db;
  }, 60000);
  beforeEach(async () => {
    const workspaceId = randomUUID(), userId = randomUUID();
    c = { workspaceId, userId, actorType: "USER", role: "OWNER" };
    clientId = randomUUID(); websiteId = randomUUID();
    await pg.query('INSERT INTO "user" (id,name,email) VALUES ($1,$1,$2)', [userId, `${userId}@example.com`]);
    await pg.query("INSERT INTO workspaces (id,name,slug) VALUES ($1,'Synthetic plan test',$2)", [workspaceId, workspaceId]);
    await pg.query("INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ($1,$2,'OWNER')", [workspaceId, userId]);
    await pg.query("INSERT INTO clients(id,workspace_id,name) VALUES($1,$2,'Synthetic client')", [clientId, workspaceId]);
    await pg.query("INSERT INTO websites(id,workspace_id,client_id,display_name,domain,canonical_url) VALUES($1,$2,$3,'Synthetic site',$4,$5)", [websiteId, workspaceId, clientId, `${websiteId}.example.com`, `https://${websiteId}.example.com`]);
    config = paymentConfiguration(environment(workspaceId));
    sessions = new Map(); subscriptions = new Map(); requests = [];
    provider = {
      verifyAccount: vi.fn(async () => {}),
      createSubscriptionCheckout: vi.fn(async request => {
        requests.push(request);
        const id = `cs_test_${request.recordId}_${request.attempt}`;
        if (!sessions.has(id)) sessions.set(id, { id, livemode: false, mode: "subscription", status: "open", url: `https://checkout.stripe.com/c/pay/${id}`, customerId: request.customerId ?? `cus_${request.recordId}`, subscriptionId: null, metadata: { service_subscription_id: request.recordId, service_payment_mode: "test" } });
        return structuredClone(sessions.get(id)!);
      }),
      retrieveSubscriptionCheckout: vi.fn(async id => structuredClone(sessions.get(id)!)),
      retrieveSubscription: vi.fn(async id => structuredClone(subscriptions.get(id)!)),
      cancelSubscriptionAtPeriodEnd: vi.fn(async id => { subscriptions.get(id)!.cancelAtPeriodEnd = true; return structuredClone(subscriptions.get(id)!); }),
    };
    await pg.exec("SET ROLE virelantic_runtime");
  });
  afterEach(async () => { await pg.exec("RESET ROLE"); });
  afterAll(async () => { await pg?.close(); });

  const periodEnd = Math.floor(Date.UTC(2027, 0, 21) / 1000);
  function input(overrides = {}) { return { clientId, websiteId, plan: "GROWTH", scopeReference: `signed-${randomUUID()}`, scopeSha256: "b".repeat(64), termsVersion: "plan-terms-v1", signedAt: "2026-01-01T00:00:00.000Z", customerEmail: "synthetic@example.com", ...overrides }; }
  async function plan(overrides = {}) { return createServiceSubscription(c, input(overrides), dependencies()); }
  async function stored(id: string) { return (await listServiceSubscriptions(c, database, "test")).find(row => row.id === id)!; }
  /** The customer finishes the card page and Stripe starts the subscription. */
  function customerPays(recordId: string, overrides: Partial<SubscriptionSnapshot> = {}) {
    const session = [...sessions.values()].filter(s => s.metadata?.service_subscription_id === recordId).at(-1)!;
    const subscriptionId = `sub_${recordId}`;
    session.status = "complete"; session.url = null; session.subscriptionId = subscriptionId;
    subscriptions.set(subscriptionId, { id: subscriptionId, livemode: false, status: "active", customerId: session.customerId!, metadata: { service_subscription_id: recordId, service_payment_mode: "test" }, cancelAtPeriodEnd: false, items: [{ currency: "usd", unitAmount: 125000, interval: "month", intervalCount: 1, quantity: 1, currentPeriodEnd: periodEnd }], ...overrides });
    return subscriptionId;
  }
  function message(recordId: string, type: string, id = `evt_${randomUUID()}`, extra: Partial<PaymentEvent> = {}): PaymentEvent {
    return { id, type, objectId: `obj_${id}`, livemode: false, subscriptionRecordId: recordId, ...extra };
  }
  async function active() {
    const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies());
    const subscriptionId = customerPays(record.id);
    await processServiceSubscriptionEvent(message(record.id, "checkout.session.completed", undefined, { sessionMode: "subscription" }), dependencies());
    return { record, subscriptionId };
  }

  it("protects the new table with forced RLS and an explicit runtime grant", async () => {
    const rows = await pg.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='service_subscriptions'");
    expect(rows.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    const grants = await pg.query<{ allowed: boolean; remove: boolean }>("SELECT has_table_privilege('virelantic_runtime','service_subscriptions','SELECT,INSERT,UPDATE') AS allowed, has_table_privilege('virelantic_runtime','service_subscriptions','DELETE') AS remove");
    expect(grants.rows[0]).toEqual({ allowed: true, remove: false });
  });
  it("is unavailable until monthly billing is switched on", async () => {
    config = paymentConfiguration(environment(c.workspaceId, { SERVICE_SUBSCRIPTIONS_ENABLED: "false" }));
    await expect(plan()).rejects.toThrow("switched off");
    await expect(processServiceSubscriptionEvent(message(randomUUID(), "invoice.paid"), dependencies())).rejects.toThrow("switched off");
  });
  it("records the published price, deduplicates the agreement and rejects a changed one", async () => {
    const data = input(); const first = await createServiceSubscription(c, data, dependencies());
    expect(first).toMatchObject({ plan: "GROWTH", monthlyCents: 125000, state: "PENDING", attempt: 1 });
    expect((await createServiceSubscription(c, data, dependencies())).id).toBe(first.id);
    await expect(createServiceSubscription(c, { ...data, plan: "PRO" }, dependencies())).rejects.toThrow("different monthly plan");
    expect((await plan({ plan: "ESSENTIALS" })).monthlyCents).toBe(75000);
    expect((await plan({ plan: "PRO" })).monthlyCents).toBe(200000);
    await expect(plan({ plan: "CUSTOM" })).rejects.toThrow();
    await expect(plan({ websiteId: randomUUID() })).rejects.toThrow("not found");
  });
  it("blocks analysts, other workspaces and direct price changes", async () => {
    const record = await plan();
    await pg.exec("RESET ROLE");
    await pg.query("UPDATE workspace_memberships SET role='ANALYST' WHERE workspace_id=$1", [c.workspaceId]);
    await pg.exec("SET ROLE virelantic_runtime");
    await expect(prepareSubscriptionCheckout({ ...c, role: "ANALYST" }, record.id, dependencies())).rejects.toThrow();
    await expect(plan()).rejects.toThrow();
    await pg.exec("RESET ROLE");
    await expect(pg.query("UPDATE service_subscriptions SET monthly_cents=75000, plan='ESSENTIALS' WHERE id=$1", [record.id])).rejects.toThrow("cannot be changed");
    await expect(pg.query("UPDATE service_subscriptions SET monthly_cents=1 WHERE id=$1", [record.id])).rejects.toThrow();
    const stranger: WorkspaceContext = { workspaceId: randomUUID(), userId: c.userId, actorType: "USER", role: "OWNER" };
    await expect(createServiceSubscription(stranger, input(), dependencies())).rejects.toThrow();
  });
  it("creates one card page per attempt and reuses it while it is open", async () => {
    const record = await plan();
    const url = await prepareSubscriptionCheckout(c, record.id, dependencies());
    expect(url).toContain("https://checkout.stripe.com/");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ recordId: record.id, attempt: 1, monthlyCents: 125000, email: "synthetic@example.com", customerId: null });
    expect(await prepareSubscriptionCheckout(c, record.id, dependencies())).toBe(url);
    expect(requests).toHaveLength(1);
    expect(await stored(record.id)).toMatchObject({ state: "PENDING", attempt: 1, customerId: `cus_${record.id}` });
  });
  it("replaces an expired card page with a new attempt for the same customer", async () => {
    const record = await plan(); const first = await prepareSubscriptionCheckout(c, record.id, dependencies());
    const session = [...sessions.values()][0]; session.status = "expired"; session.url = null;
    const second = await prepareSubscriptionCheckout(c, record.id, dependencies());
    expect(second).not.toBe(first);
    expect(requests[1]).toMatchObject({ attempt: 2, customerId: `cus_${record.id}` });
    expect((await stored(record.id)).attempt).toBe(2);
  });
  it("holds an uncertain attempt instead of creating a second card page", async () => {
    const record = await plan();
    vi.mocked(provider.createSubscriptionCheckout).mockRejectedValueOnce(new Error("Synthetic timeout"));
    await expect(prepareSubscriptionCheckout(c, record.id, dependencies())).rejects.toThrow("timeout");
    // The retry repeats attempt 1, which Stripe deduplicates by its idempotency key.
    await prepareSubscriptionCheckout(c, record.id, dependencies());
    expect(requests.map(request => request.attempt)).toEqual([1]);
    expect(vi.mocked(provider.createSubscriptionCheckout).mock.calls.map(call => call[0].attempt)).toEqual([1, 1]);
  });
  it("refuses a card page while collection is held or the client is archived", async () => {
    const record = await plan();
    await pg.exec("RESET ROLE"); await pg.query("UPDATE clients SET archived_at=now() WHERE id=$1", [clientId]); await pg.exec("SET ROLE virelantic_runtime");
    await expect(prepareSubscriptionCheckout(c, record.id, dependencies())).rejects.toThrow("paused or archived");
    expect(requests).toHaveLength(0);
  });
  it("activates the plan from the signed message and never trusts the message itself", async () => {
    const { record, subscriptionId } = await active();
    expect(await stored(record.id)).toMatchObject({ state: "ACTIVE", subscriptionId, cancelAtPeriodEnd: false });
    expect((await stored(record.id)).currentPeriodEnd?.getTime()).toBe(periodEnd * 1000);
    await expect(prepareSubscriptionCheckout(c, record.id, dependencies())).rejects.toThrow("already has a subscription");
  });
  it("records the first payment when its message arrives before the card page message", async () => {
    const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies()); customerPays(record.id);
    expect(await processServiceSubscriptionEvent(message(record.id, "invoice.paid"), dependencies())).toBe("RECONCILED");
    expect(await stored(record.id)).toMatchObject({ state: "ACTIVE" });
    expect((await stored(record.id)).lastPaidAt).toBeInstanceOf(Date);
  });
  it("processes each message once and retries after an outage", async () => {
    const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies()); customerPays(record.id);
    const first = message(record.id, "checkout.session.completed", "evt_once", { sessionMode: "subscription" });
    vi.mocked(provider.retrieveSubscriptionCheckout).mockRejectedValueOnce(new Error("Synthetic outage"));
    await expect(processServiceSubscriptionEvent(first, dependencies())).rejects.toThrow("outage");
    expect((await stored(record.id)).state).toBe("PENDING");
    expect(await processServiceSubscriptionEvent(first, dependencies())).toBe("RECONCILED");
    expect(await processServiceSubscriptionEvent(first, dependencies())).toBe("DUPLICATE");
  });
  it("rejects a subscription with the wrong price, customer or record", async () => {
    for (const wrong of [{ items: [{ currency: "usd", unitAmount: 100, interval: "month", intervalCount: 1, quantity: 1, currentPeriodEnd: periodEnd }] }, { customerId: "cus_other" }, { metadata: { service_subscription_id: randomUUID(), service_payment_mode: "test" } }, { livemode: true }] as Array<Partial<SubscriptionSnapshot>>) {
      const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies()); customerPays(record.id, wrong);
      await expect(processServiceSubscriptionEvent(message(record.id, "checkout.session.completed", undefined, { sessionMode: "subscription" }), dependencies())).rejects.toThrow("does not match");
      expect(await stored(record.id)).toMatchObject({ state: "PENDING", subscriptionId: null });
    }
  });
  it("records monthly payments, failed charges and recovery", async () => {
    const { record, subscriptionId } = await active();
    expect(await processServiceSubscriptionEvent(message(record.id, "invoice.paid"), dependencies())).toBe("RECONCILED");
    expect((await stored(record.id)).lastPaidAt).toBeInstanceOf(Date);
    subscriptions.get(subscriptionId)!.status = "past_due";
    expect(await processServiceSubscriptionEvent(message(record.id, "invoice.payment_failed"), dependencies())).toBe("PAYMENT_FAILED");
    expect((await stored(record.id)).state).toBe("PAST_DUE");
    subscriptions.get(subscriptionId)!.status = "active";
    // Matched by the Stripe subscription id when the message carries no record id.
    expect(await processServiceSubscriptionEvent({ id: "evt_recovered", type: "customer.subscription.updated", objectId: subscriptionId, livemode: false, subscriptionId }, dependencies())).toBe("RECONCILED");
    expect((await stored(record.id)).state).toBe("ACTIVE");
  });
  it("stops future charges at the end of the paid month and keeps a cancelled plan cancelled", async () => {
    const { record, subscriptionId } = await active();
    await cancelServiceSubscription(c, record.id, dependencies());
    expect(provider.cancelSubscriptionAtPeriodEnd).toHaveBeenCalledWith(subscriptionId);
    expect(await stored(record.id)).toMatchObject({ state: "ACTIVE", cancelAtPeriodEnd: true });
    subscriptions.get(subscriptionId)!.status = "canceled";
    await processServiceSubscriptionEvent(message(record.id, "customer.subscription.deleted"), dependencies());
    expect((await stored(record.id)).state).toBe("CANCELED");
    subscriptions.get(subscriptionId)!.status = "active";
    await reconcileServiceSubscription(c, record.id, dependencies());
    expect((await stored(record.id)).state).toBe("CANCELED");
    await expect(cancelServiceSubscription(c, record.id, dependencies())).rejects.toThrow("already cancelled");
  });
  it("does not cancel a Stripe subscription that fails verification", async () => {
    const { record, subscriptionId } = await active();
    subscriptions.get(subscriptionId)!.customerId = "cus_other";
    await expect(cancelServiceSubscription(c, record.id, dependencies())).rejects.toThrow("does not match");
    expect(provider.cancelSubscriptionAtPeriodEnd).not.toHaveBeenCalled();
  });
  it("refreshes a completed card page on request when the message was missed", async () => {
    const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies()); customerPays(record.id);
    await reconcileServiceSubscription(c, record.id, dependencies());
    expect((await stored(record.id)).state).toBe("ACTIVE");
  });
  it("flags unknown records for review, ignores unrelated messages and rejects the wrong mode or merchant", async () => {
    expect(await processServiceSubscriptionEvent(message(randomUUID(), "invoice.paid"), dependencies())).toBe("UNMATCHED_REVIEW");
    expect(await processServiceSubscriptionEvent({ id: "evt_unrelated", type: "invoice.paid", objectId: "in_other", livemode: false }, dependencies())).toBe("IGNORED");
    await expect(processServiceSubscriptionEvent({ ...message(randomUUID(), "invoice.paid"), livemode: true }, dependencies())).rejects.toThrow("Wrong mode");
    await expect(processServiceSubscriptionEvent({ ...message(randomUUID(), "invoice.paid"), account: "acct_other" }, dependencies())).rejects.toThrow("Wrong mode");
  });
  it("routes only subscription messages to monthly billing", () => {
    const base = { id: "evt", objectId: "obj", livemode: false };
    expect(isServiceSubscriptionEvent({ ...base, type: "invoice.paid" })).toBe(true);
    expect(isServiceSubscriptionEvent({ ...base, type: "customer.subscription.deleted" })).toBe(true);
    expect(isServiceSubscriptionEvent({ ...base, type: "checkout.session.completed", sessionMode: "subscription" })).toBe(true);
    expect(isServiceSubscriptionEvent({ ...base, type: "checkout.session.completed", sessionMode: "payment" })).toBe(false);
    expect(isServiceSubscriptionEvent({ ...base, type: "charge.refunded" })).toBe(false);
  });
  it("exports monthly plans without their card page links", async () => {
    const record = await plan(); await prepareSubscriptionCheckout(c, record.id, dependencies());
    const exported = await exportWorkspace(c, c.workspaceId, database);
    expect(exported.counts.service_subscriptions).toBe(1);
    expect(JSON.stringify(exported)).not.toContain("checkout.stripe.com");
  });
});
