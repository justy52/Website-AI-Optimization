import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { activityEvents, clients, servicePaymentEvents, serviceSubscriptions, websites } from "@/db/schema";
import { withTenantContext } from "@/db/tenant";
import type { WorkspaceContext } from "@/domain/tenancy/context";
import { isStripeCheckoutUrl, paymentConfiguration, ServicePaymentError, type PaymentMode } from "@/domain/payments/policy";
import { StripeServicePayments, type PaymentEvent, type ServiceSubscriptionProvider, type SubscriptionSession } from "@/domain/payments/stripe";
import { planLabel, planMonthlyCents, subscriptionInput, verifySubscription, type SubscriptionSnapshot } from "@/domain/payments/subscriptions";
import { enforceActionRateLimit } from "./operations";
import { assertMerchantWorkspace, authorize, type Tx } from "./service-payments";

type Configuration = ReturnType<typeof paymentConfiguration>;
type Dependencies = { database?: typeof db; configuration?: Configuration; provider?: ServiceSubscriptionProvider };
type Record = typeof serviceSubscriptions.$inferSelect;

function setup(deps: Dependencies) {
  const configuration = deps.configuration ?? paymentConfiguration();
  if (!configuration.subscriptionsEnabled) throw new ServicePaymentError("Monthly billing is switched off.");
  return { database: deps.database ?? db, config: configuration, provider: deps.provider ?? new StripeServicePayments(configuration) };
}
async function activity(tx: Tx, c: WorkspaceContext, action: string, id: string, summary: { [key: string]: unknown } = {}) {
  await tx.insert(activityEvents).values({ workspaceId: c.workspaceId, actorType: c.actorType, actorUserId: c.userId, action, resourceType: "service_subscription", resourceId: id, summary });
}
/** A plan keeps the merchant, seller and approval it was signed under. */
function assertBinding(record: Record, config: Configuration) {
  if (record.merchantAccountId !== config.accountId || record.baseUrl !== config.baseUrl || (config.live && (record.legalSeller !== config.live.legalSeller || record.activationApprovalReference !== config.live.approvalReference))) throw new ServicePaymentError("Merchant, legal seller or approval changed since this plan was signed; review the agreement before taking payment.");
}
const mine = (c: WorkspaceContext, config: Configuration, id: string) => and(eq(serviceSubscriptions.workspaceId, c.workspaceId), eq(serviceSubscriptions.paymentMode, config.mode), eq(serviceSubscriptions.id, id));

export async function createServiceSubscription(c: WorkspaceContext, input: unknown, deps: Dependencies = {}) {
  const { database, config } = setup(deps);
  assertMerchantWorkspace(c, config);
  await enforceActionRateLimit(c, "service_payment", database);
  const data = subscriptionInput.parse(input);
  if (config.live && data.termsVersion !== config.subscriptionTermsVersion) throw new ServicePaymentError("The signed agreement must use the approved monthly plan terms version.");
  return withTenantContext(database, c, async tx => {
    await authorize(tx, c, true);
    const [site] = await tx.select({ id: websites.id }).from(websites).innerJoin(clients, and(eq(clients.id, websites.clientId), eq(clients.workspaceId, websites.workspaceId))).where(and(eq(websites.workspaceId, c.workspaceId), eq(websites.clientId, data.clientId), eq(websites.id, data.websiteId), isNull(websites.archivedAt), isNull(clients.archivedAt)));
    if (!site) throw new ServicePaymentError("Active client website not found.");
    const [existing] = await tx.select().from(serviceSubscriptions).where(and(eq(serviceSubscriptions.workspaceId, c.workspaceId), eq(serviceSubscriptions.paymentMode, config.mode), eq(serviceSubscriptions.scopeReference, data.scopeReference)));
    if (existing) {
      assertBinding(existing, config);
      if (existing.clientId !== data.clientId || existing.websiteId !== data.websiteId || existing.scopeSha256 !== data.scopeSha256 || existing.plan !== data.plan || existing.customerEmail !== data.customerEmail || existing.termsVersion !== data.termsVersion || existing.signedAt.getTime() !== new Date(data.signedAt).getTime()) throw new ServicePaymentError("That agreement name already belongs to a different monthly plan.");
      return existing;
    }
    const [record] = await tx.insert(serviceSubscriptions).values({ ...data, monthlyCents: planMonthlyCents(data.plan), paymentMode: config.mode, merchantAccountId: config.accountId, legalSeller: config.live?.legalSeller, activationApprovalReference: config.live?.approvalReference, workspaceId: c.workspaceId, signedAt: new Date(data.signedAt), baseUrl: config.baseUrl, createdBy: c.userId! }).returning();
    await activity(tx, c, "service.subscription.recorded", record.id, { scopeSha256: record.scopeSha256, plan: record.plan, paymentMode: config.mode });
    return record;
  });
}

async function assertActiveTarget(tx: Tx, c: WorkspaceContext, record: Record) {
  const [target] = await tx.select({ id: websites.id }).from(websites).innerJoin(clients, and(eq(clients.id, websites.clientId), eq(clients.workspaceId, websites.workspaceId))).where(and(eq(websites.workspaceId, c.workspaceId), eq(websites.id, record.websiteId), eq(clients.id, record.clientId), eq(clients.status, "ACTIVE"), isNull(clients.archivedAt), isNull(websites.archivedAt)));
  if (!target) throw new ServicePaymentError("The client or website is paused or archived; a new payment page is blocked.");
}

function assertSession(record: Record, config: Configuration, session: SubscriptionSession) {
  if (session.livemode !== (config.mode === "live") || session.mode !== "subscription" || session.metadata?.service_subscription_id !== record.id || (session.metadata?.service_payment_mode ?? "test") !== config.mode || !session.customerId || (record.customerId !== null && record.customerId !== session.customerId) || (session.url !== null && !isStripeCheckoutUrl(session.url))) throw new ServicePaymentError("Unexpected payment page from Stripe; review before retrying.");
}

/** Copy the current Stripe status onto the record. Stripe is the source of truth. */
async function applySubscription(tx: Tx, c: WorkspaceContext, record: Record, snapshot: SubscriptionSnapshot, paid = false) {
  const verified = verifySubscription(record, snapshot);
  const state = record.state === "CANCELED" ? "CANCELED" : verified.state;
  await tx.update(serviceSubscriptions).set({ customerId: record.customerId, subscriptionId: snapshot.id, state, currentPeriodEnd: verified.currentPeriodEnd ?? record.currentPeriodEnd, cancelAtPeriodEnd: verified.cancelAtPeriodEnd, lastPaidAt: paid ? new Date() : record.lastPaidAt, reviewReason: state === "REVIEW" ? "STRIPE_STATUS_NEEDS_REVIEW" : null, updatedAt: new Date() }).where(and(eq(serviceSubscriptions.workspaceId, c.workspaceId), eq(serviceSubscriptions.paymentMode, record.paymentMode), eq(serviceSubscriptions.id, record.id)));
  if (state !== record.state) await activity(tx, c, "service.subscription.reconciled", record.id, { previousState: record.state, state });
  return state;
}

/** Bind the subscription a completed payment page created, then copy its status. */
async function bindFromSession(tx: Tx, c: WorkspaceContext, config: Configuration, provider: ServiceSubscriptionProvider, record: Record, session: SubscriptionSession, paid = false) {
  assertSession(record, config, session);
  if (session.status !== "complete" || !session.subscriptionId) return null;
  const bound = { ...record, customerId: session.customerId };
  return applySubscription(tx, c, bound, await provider.retrieveSubscription(session.subscriptionId), paid);
}

const HOLD_MS = 23 * 60 * 60 * 1000;
const MINIMUM_REMAINING_MS = 31 * 60 * 1000;

/**
 * Open the Stripe page where the customer enters a card for the monthly plan.
 * Returns the page address. An unused page that expired is replaced by a new one.
 */
export async function prepareSubscriptionCheckout(c: WorkspaceContext, recordId: string, deps: Dependencies = {}) {
  const { database, config, provider } = setup(deps); assertMerchantWorkspace(c, config); z.uuid().parse(recordId);
  if (!config.collectionEnabled) throw new ServicePaymentError("Live collection is held. Monthly plans can be recorded, but no payment page can be created.");
  await enforceActionRateLimit(c, "service_payment", database);
  // Commit the attempt and its expiry before calling Stripe. An uncertain outcome
  // can only repeat this exact attempt until its page could no longer be paid.
  const reserved = await withTenantContext(database, c, async tx => {
    await authorize(tx, c, true);
    const [record] = await tx.select().from(serviceSubscriptions).where(mine(c, config, recordId)).for("update");
    if (!record) throw new ServicePaymentError("Monthly plan not found.");
    assertBinding(record, config);
    if (record.state !== "PENDING" || record.subscriptionId) throw new ServicePaymentError("This plan already has a subscription. Update it from Stripe instead.");
    await assertActiveTarget(tx, c, record);
    const now = Date.now();
    if (record.expiresAt && !record.sessionId && record.expiresAt.getTime() > now && record.expiresAt.getTime() < now + MINIMUM_REMAINING_MS) throw new ServicePaymentError("An earlier attempt has not lapsed yet. Try again in half an hour.");
    let session: SubscriptionSession | null = null;
    if (record.sessionId) {
      session = await provider.retrieveSubscriptionCheckout(record.sessionId);
      assertSession(record, config, session);
      if (session.status === "complete") { await bindFromSession(tx, c, config, provider, record, session); return { record, url: null as string | null, done: true }; }
      if (session.status === "open" && session.url) return { record, url: session.url, done: true };
    }
    const lapsed = record.sessionId ? session?.status === "expired" : record.expiresAt !== null && record.expiresAt.getTime() <= now;
    if (record.expiresAt && !lapsed) return { record, url: null, done: false };
    const attemptedAt = new Date(now);
    const [next] = await tx.update(serviceSubscriptions).set({ attempt: record.expiresAt ? record.attempt + 1 : record.attempt, sessionId: null, checkoutUrl: null, attemptedAt, expiresAt: new Date(now + HOLD_MS), updatedAt: attemptedAt }).where(mine(c, config, recordId)).returning();
    await activity(tx, c, "service.subscription.checkout.reserved", recordId, { attempt: next.attempt });
    return { record: next, url: null, done: false };
  });
  if (reserved.done) {
    if (!reserved.url) throw new ServicePaymentError("The customer has already completed the payment page. The plan's status has been refreshed.");
    return reserved.url;
  }
  return withTenantContext(database, c, async tx => {
    await authorize(tx, c, true);
    const [locked] = await tx.select().from(serviceSubscriptions).where(mine(c, config, recordId)).for("update");
    if (locked.state !== "PENDING" || locked.subscriptionId || locked.sessionId || locked.attempt !== reserved.record.attempt || !locked.expiresAt || locked.expiresAt.getTime() < Date.now() + MINIMUM_REMAINING_MS) throw new ServicePaymentError("The plan changed while the payment page was being prepared. Reload and try again.");
    await provider.verifyAccount();
    const session = await provider.createSubscriptionCheckout({ recordId, attempt: locked.attempt, email: locked.customerEmail, customerId: locked.customerId, monthlyCents: locked.monthlyCents, label: `Virelantic ${planLabel(locked.plan)}${config.mode === "test" ? " (TEST)" : ""}`, baseUrl: locked.baseUrl, expiresAt: locked.expiresAt });
    assertSession(locked, config, session);
    if (!session.id.startsWith(`cs_${config.mode}_`) || !session.url) throw new ServicePaymentError("Unexpected payment page from Stripe; review before retrying.");
    await tx.update(serviceSubscriptions).set({ customerId: session.customerId, sessionId: session.id, checkoutUrl: session.url, updatedAt: new Date() }).where(mine(c, config, recordId));
    await activity(tx, c, "service.subscription.checkout.prepared", recordId, { sessionId: session.id, attempt: locked.attempt });
    return session.url;
  });
}

/** Refresh a plan from Stripe on request. Creates nothing. */
export async function reconcileServiceSubscription(c: WorkspaceContext, recordId: string, deps: Dependencies = {}) {
  const { database, config, provider } = setup(deps); assertMerchantWorkspace(c, config); z.uuid().parse(recordId);
  await enforceActionRateLimit(c, "service_payment", database);
  await withTenantContext(database, c, async tx => {
    await authorize(tx, c, true);
    const [record] = await tx.select().from(serviceSubscriptions).where(mine(c, config, recordId)).for("update");
    if (!record || record.merchantAccountId !== config.accountId) throw new ServicePaymentError("Monthly plan not found.");
    await provider.verifyAccount("reconciliation");
    if (record.subscriptionId) await applySubscription(tx, c, record, await provider.retrieveSubscription(record.subscriptionId));
    else if (record.sessionId) await bindFromSession(tx, c, config, provider, record, await provider.retrieveSubscriptionCheckout(record.sessionId));
    else throw new ServicePaymentError("No payment page has been created for this plan yet.");
  });
}

/** Stop future charges. The customer keeps the plan until the period they paid for ends. */
export async function cancelServiceSubscription(c: WorkspaceContext, recordId: string, deps: Dependencies = {}) {
  const { database, config, provider } = setup(deps); assertMerchantWorkspace(c, config); z.uuid().parse(recordId);
  await enforceActionRateLimit(c, "service_payment", database);
  await withTenantContext(database, c, async tx => {
    await authorize(tx, c, true);
    const [record] = await tx.select().from(serviceSubscriptions).where(mine(c, config, recordId)).for("update");
    if (!record?.subscriptionId || record.merchantAccountId !== config.accountId) throw new ServicePaymentError("This plan has no active subscription to cancel.");
    if (record.state === "CANCELED") throw new ServicePaymentError("This plan is already cancelled.");
    await provider.verifyAccount("reconciliation");
    // Check it is the right subscription before changing anything at Stripe.
    verifySubscription(record, await provider.retrieveSubscription(record.subscriptionId));
    await applySubscription(tx, c, record, await provider.cancelSubscriptionAtPeriodEnd(record.subscriptionId));
    await activity(tx, c, "service.subscription.cancel_requested", recordId);
  });
}

/** Whether a signed Stripe message belongs to monthly billing rather than a one-time payment. */
export function isServiceSubscriptionEvent(event: PaymentEvent) {
  return event.type.startsWith("customer.subscription.") || event.type.startsWith("invoice.") || (event.type.startsWith("checkout.session.") && event.sessionMode === "subscription");
}

/**
 * Apply a signed Stripe message about a monthly plan. Each message is recorded
 * once; a failed attempt is kept as FAILED_RETRY so Stripe's retry is processed.
 */
export async function processServiceSubscriptionEvent(event: PaymentEvent, deps: Dependencies = {}) {
  const { database, config, provider } = setup(deps);
  if (event.livemode !== (config.mode === "live") || (event.account && event.account !== config.accountId)) throw new ServicePaymentError("Wrong mode or merchant account.");
  const c: WorkspaceContext = { workspaceId: config.workspaceId, actorType: "SYSTEM", role: "ADMIN", correlationId: "service-payment-webhook" };
  const receipt = and(eq(servicePaymentEvents.workspaceId, c.workspaceId), eq(servicePaymentEvents.paymentMode, config.mode), eq(servicePaymentEvents.accountId, config.accountId), eq(servicePaymentEvents.eventId, event.id));
  try { return await withTenantContext(database, c, async tx => {
    const [fresh] = await tx.insert(servicePaymentEvents).values({ workspaceId: c.workspaceId, paymentMode: config.mode, accountId: config.accountId, eventId: event.id, eventType: event.type, objectId: event.objectId, outcome: "RECEIVED" }).onConflictDoNothing().returning();
    if (!fresh) {
      const [previous] = await tx.select().from(servicePaymentEvents).where(receipt).for("update");
      if (previous.outcome !== "FAILED_RETRY") return "DUPLICATE";
    }
    await provider.verifyAccount("reconciliation");
    const recordId = event.subscriptionRecordId && z.uuid().safeParse(event.subscriptionRecordId).success ? event.subscriptionRecordId : undefined;
    const scope = and(eq(serviceSubscriptions.workspaceId, c.workspaceId), eq(serviceSubscriptions.paymentMode, config.mode), eq(serviceSubscriptions.merchantAccountId, config.accountId));
    const [record] = recordId ? await tx.select().from(serviceSubscriptions).where(and(scope, eq(serviceSubscriptions.id, recordId))).for("update")
      : event.subscriptionId ? await tx.select().from(serviceSubscriptions).where(and(scope, eq(serviceSubscriptions.subscriptionId, event.subscriptionId))).for("update")
      : [];
    let outcome = "IGNORED";
    if (!record) outcome = event.subscriptionRecordId ? "UNMATCHED_REVIEW" : "IGNORED";
    else if (event.type === "checkout.session.expired") outcome = "IGNORED";
    else if (!record.subscriptionId) {
      // The first message can arrive before the payment page is saved. Stripe retries.
      if (!record.sessionId) throw new ServicePaymentError("Payment page is not saved yet; retry.");
      const state = await bindFromSession(tx, c, config, provider, record, await provider.retrieveSubscriptionCheckout(record.sessionId), event.type === "invoice.paid");
      outcome = state ? "RECONCILED" : "IGNORED";
    } else {
      await applySubscription(tx, c, record, await provider.retrieveSubscription(record.subscriptionId), event.type === "invoice.paid");
      outcome = event.type === "invoice.payment_failed" ? "PAYMENT_FAILED" : "RECONCILED";
    }
    await tx.update(servicePaymentEvents).set({ outcome }).where(receipt);
    return outcome;
  }); } catch (error) {
    await withTenantContext(database, c, tx => tx.insert(servicePaymentEvents).values({ workspaceId: c.workspaceId, paymentMode: config.mode, accountId: config.accountId, eventId: event.id, eventType: event.type, objectId: event.objectId, outcome: "FAILED_RETRY" }).onConflictDoNothing());
    throw error;
  }
}

export async function listServiceSubscriptions(c: WorkspaceContext, database = db, mode: PaymentMode = "test") {
  return withTenantContext(database, c, async tx => {
    await authorize(tx, c, false);
    return tx.select().from(serviceSubscriptions).where(and(eq(serviceSubscriptions.workspaceId, c.workspaceId), eq(serviceSubscriptions.paymentMode, mode))).orderBy(desc(serviceSubscriptions.createdAt)).limit(100);
  });
}
