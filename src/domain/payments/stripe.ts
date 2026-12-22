import Stripe from "stripe";
import { STRIPE_SERVICE_API_VERSION, ServicePaymentError, type PaymentConfiguration, type SessionSnapshot } from "./policy";
import { expectedWebhookEvents, type SubscriptionSnapshot } from "./subscriptions";

export type CheckoutRequest = {
  paymentId: string; orderId: string; email: string; amountCents: number;
  label: string; baseUrl: string; expiresAt: Date;
};
export type ProviderSession = SessionSnapshot & { url: string | null; financialReview: boolean };
export interface ServicePaymentProvider {
  verifyAccount(purpose?: "collection" | "reconciliation"): Promise<void>;
  createCheckout(input: CheckoutRequest): Promise<ProviderSession>;
  retrieveCheckout(id: string): Promise<ProviderSession>;
  paymentIdForCharge(chargeId: string): Promise<string | undefined>;
}
export type PaymentEvent = {
  id: string; type: string; livemode: boolean; account?: string; objectId: string; paymentId?: string;
  /** Checkout mode, on checkout events: "payment" for one-time, "subscription" for monthly plans. */
  sessionMode?: string;
  /** Stripe subscription the event concerns, when it names one. */
  subscriptionId?: string;
  /** The app's monthly plan record, from the metadata set when its checkout was created. */
  subscriptionRecordId?: string;
};

export type SubscriptionCheckoutRequest = {
  recordId: string; attempt: number; email: string; customerId: string | null;
  monthlyCents: number; label: string; baseUrl: string; expiresAt: Date;
};
/** A subscription-mode Checkout session, reduced to what the app checks. */
export type SubscriptionSession = {
  id: string; livemode: boolean; mode: string; status: string | null; url: string | null;
  customerId: string | null; subscriptionId: string | null; metadata: Record<string, string> | null;
};
export interface ServiceSubscriptionProvider {
  verifyAccount(purpose?: "collection" | "reconciliation"): Promise<void>;
  createSubscriptionCheckout(input: SubscriptionCheckoutRequest): Promise<SubscriptionSession>;
  retrieveSubscriptionCheckout(id: string): Promise<SubscriptionSession>;
  retrieveSubscription(id: string): Promise<SubscriptionSnapshot>;
  cancelSubscriptionAtPeriodEnd(id: string): Promise<SubscriptionSnapshot>;
}

const idOf = (value: string | { id: string } | null | undefined) => typeof value === "string" ? value : value?.id ?? null;

export class StripeServicePayments implements ServicePaymentProvider, ServiceSubscriptionProvider {
  readonly stripe: Stripe;
  constructor(private readonly config: PaymentConfiguration) {
    if (!["test", "live"].includes(config.mode) || !new RegExp(`^(sk|rk)_${config.mode}_[A-Za-z0-9]+$`).test(config.secretKey) || (config.mode === "live" && !config.live)) throw new ServicePaymentError("Payment credentials do not match the explicit configuration.");
    this.stripe = new Stripe(config.secretKey, { apiVersion: STRIPE_SERVICE_API_VERSION, maxNetworkRetries: 1, timeout: 15000 });
  }
  async verifyAccount(purpose: "collection" | "reconciliation" = "collection") {
    const account: Stripe.Account = await this.stripe.rawRequest("GET", "/v1/account");
    if (account.id !== this.config.accountId) throw new ServicePaymentError("Stripe key belongs to a different merchant account.");
    if (this.config.mode === "live" && purpose === "collection") {
      const requirements = account.requirements;
      // Name each failed condition so the owner knows what to finish in Stripe.
      // These are Stripe's own status and requirement names, not account data.
      const gaps: string[] = [];
      const names = (list: string[] | null | undefined) => (list ?? []).slice(0, 5).map(item => item.replace(/[^a-z0-9_.]/gi, "").slice(0, 60)).join(", ");
      if (!account.charges_enabled) gaps.push("charges are not enabled");
      if (!account.payouts_enabled) gaps.push("payouts are not enabled");
      if (!account.details_submitted) gaps.push("account details are not submitted");
      if (account.capabilities?.card_payments !== "active") gaps.push(`card payments capability is ${account.capabilities ? String(account.capabilities.card_payments ?? "missing").replace(/[^a-z_]/gi, "") : "not reported to this key"}`);
      // Stripe omits the requirements list for a restricted key. Owner decision
      // (2026-11-12): when it is not visible, rely on the four conditions above,
      // which Stripe itself turns off for any blocking problem. When the list is
      // visible it is still enforced in full.
      if (requirements) {
        if (requirements.disabled_reason) gaps.push(`Stripe reports the account as disabled (${requirements.disabled_reason.replace(/[^a-z0-9_.]/gi, "").slice(0, 60)})`);
        if ((requirements.currently_due?.length ?? 0) > 0) gaps.push(`information due now: ${names(requirements.currently_due)}`);
        if ((requirements.past_due?.length ?? 0) > 0) gaps.push(`information past due: ${names(requirements.past_due)}`);
        if ((requirements.pending_verification?.length ?? 0) > 0) gaps.push(`Stripe is still verifying: ${names(requirements.pending_verification)}`);
      }
      if (gaps.length > 0) throw new ServicePaymentError(`Merchant activation, payouts, card capability or account verification is incomplete: ${gaps.join("; ")}.`.slice(0, 290));
      const endpoint = await this.stripe.webhookEndpoints.retrieve(this.config.live!.webhookEndpointId);
      const expected = expectedWebhookEvents(this.config.subscriptionsEnabled === true);
      if (endpoint.id !== this.config.live!.webhookEndpointId || endpoint.livemode !== true || endpoint.status !== "enabled" || endpoint.url !== `${this.config.baseUrl}/api/service-payments/stripe` || endpoint.api_version !== STRIPE_SERVICE_API_VERSION || endpoint.enabled_events.length !== expected.length || !expected.every(type => endpoint.enabled_events.includes(type))) throw new ServicePaymentError("Live webhook endpoint mode, origin, version or event selection does not match the approved configuration.");
    }
  }
  private async normalize(session: Stripe.Checkout.Session): Promise<ProviderSession> {
    let financialReview = false;
    if (session.payment_intent) {
      const intent = await this.stripe.paymentIntents.retrieve(typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent.id, { expand: ["latest_charge"] });
      const charge = intent.latest_charge;
      financialReview = typeof charge === "object" && charge !== null && (charge.refunded || charge.amount_refunded > 0 || charge.disputed);
    }
    if (session.livemode !== (this.config.mode === "live")) throw new ServicePaymentError("Provider session belongs to the other payment mode.");
    return { ...session, financialReview };
  }
  async createCheckout(input: CheckoutRequest) {
    if (!this.config.collectionEnabled) throw new ServicePaymentError("Live collection is held.");
    const live = this.config.mode === "live";
    // Preserve the tested request/key shape for uncertain legacy test reservations.
    const namespace = live ? "service-live" : "service";
    const customer = await this.stripe.customers.create({ email: input.email, metadata: { service_order_id: input.orderId, ...(live ? { service_payment_mode: "live" } : {}) } }, { idempotencyKey: `${namespace}-customer:${input.paymentId}` });
    if (customer.livemode !== live) throw new ServicePaymentError("Provider customer belongs to the other payment mode.");
    const metadata = { service_payment_id: input.paymentId, service_order_id: input.orderId, ...(live ? { service_payment_mode: "live" } : {}) };
    const session = await this.stripe.checkout.sessions.create({
      mode: "payment", customer: customer.id,
      allowed_payment_method_types: ["card"],
      client_reference_id: input.paymentId,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: input.amountCents, product_data: { name: input.label } } }],
      metadata, payment_intent_data: { metadata },
      expires_at: Math.floor(input.expiresAt.getTime() / 1000),
      success_url: `${input.baseUrl}/service-payment/return`, cancel_url: `${input.baseUrl}/service-payment/return?canceled=1`,
    }, { idempotencyKey: `${namespace}-checkout:${input.paymentId}` });
    return this.normalize(session);
  }
  async retrieveCheckout(id: string) { return this.normalize(await this.stripe.checkout.sessions.retrieve(id)); }

  // Monthly plans. The customer enters a card once on Stripe's hosted page and
  // Stripe charges it each month until the subscription is cancelled.
  private subscriptionSession(session: Stripe.Checkout.Session): SubscriptionSession {
    if (session.livemode !== (this.config.mode === "live")) throw new ServicePaymentError("Provider session belongs to the other payment mode.");
    return { id: session.id, livemode: session.livemode, mode: session.mode, status: session.status, url: session.url, customerId: idOf(session.customer), subscriptionId: idOf(session.subscription), metadata: session.metadata };
  }
  private subscriptionSnapshot(subscription: Stripe.Subscription): SubscriptionSnapshot {
    if (subscription.livemode !== (this.config.mode === "live")) throw new ServicePaymentError("Provider subscription belongs to the other payment mode.");
    return {
      id: subscription.id, livemode: subscription.livemode, status: subscription.status, customerId: idOf(subscription.customer) ?? "",
      metadata: subscription.metadata, cancelAtPeriodEnd: subscription.cancel_at_period_end,
      items: subscription.items.data.map(item => ({ currency: item.price.currency, unitAmount: item.price.unit_amount, interval: item.price.recurring?.interval ?? null, intervalCount: item.price.recurring?.interval_count ?? null, quantity: item.quantity ?? null, currentPeriodEnd: item.current_period_end ?? null })),
    };
  }
  async createSubscriptionCheckout(input: SubscriptionCheckoutRequest) {
    if (!this.config.collectionEnabled) throw new ServicePaymentError("Live collection is held.");
    if (!this.config.subscriptionsEnabled) throw new ServicePaymentError("Monthly billing is switched off.");
    const live = this.config.mode === "live";
    const namespace = live ? "service-live-subscription" : "service-subscription";
    const metadata = { service_subscription_id: input.recordId, service_payment_mode: this.config.mode };
    let customerId = input.customerId;
    if (!customerId) {
      const customer = await this.stripe.customers.create({ email: input.email, metadata }, { idempotencyKey: `${namespace}-customer:${input.recordId}` });
      if (customer.livemode !== live) throw new ServicePaymentError("Provider customer belongs to the other payment mode.");
      customerId = customer.id;
    }
    const session = await this.stripe.checkout.sessions.create({
      mode: "subscription", customer: customerId,
      allowed_payment_method_types: ["card"],
      client_reference_id: input.recordId,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: input.monthlyCents, recurring: { interval: "month", interval_count: 1 }, product_data: { name: input.label } } }],
      metadata, subscription_data: { metadata },
      expires_at: Math.floor(input.expiresAt.getTime() / 1000),
      success_url: `${input.baseUrl}/service-payment/return`, cancel_url: `${input.baseUrl}/service-payment/return?canceled=1`,
    }, { idempotencyKey: `${namespace}-checkout:${input.recordId}:${input.attempt}` });
    return this.subscriptionSession(session);
  }
  async retrieveSubscriptionCheckout(id: string) { return this.subscriptionSession(await this.stripe.checkout.sessions.retrieve(id)); }
  async retrieveSubscription(id: string) { return this.subscriptionSnapshot(await this.stripe.subscriptions.retrieve(id)); }
  async cancelSubscriptionAtPeriodEnd(id: string) { return this.subscriptionSnapshot(await this.stripe.subscriptions.update(id, { cancel_at_period_end: true })); }
  async paymentIdForCharge(id: string) {
    const charge = await this.stripe.charges.retrieve(id);
    if (charge.livemode !== (this.config.mode === "live")) throw new ServicePaymentError("Charge belongs to the other payment mode.");
    return charge.metadata.service_payment_id;
  }
}

export function parsePaymentEvent(stripe: Stripe, body: string, signature: string, secret: string): PaymentEvent {
  const event = stripe.webhooks.constructEvent(body, signature, secret, 300);
  const object = event.data.object as unknown as {
    id: string; mode?: string; charge?: string | { id: string }; metadata?: Record<string, string> | null;
    subscription?: string | { id: string } | null;
    parent?: { subscription_details?: { subscription?: string | { id: string }; metadata?: Record<string, string> | null } | null } | null;
  };
  const checkout = event.type.startsWith("checkout.session.");
  const invoice = event.type.startsWith("invoice.");
  const details = invoice ? object.parent?.subscription_details : undefined;
  const subscriptionId = event.type.startsWith("customer.subscription.") ? object.id : checkout ? idOf(object.subscription) : idOf(details?.subscription);
  const subscriptionRecordId = invoice ? details?.metadata?.service_subscription_id : object.metadata?.service_subscription_id;
  return {
    id: event.id, type: event.type, livemode: event.livemode, account: event.account,
    objectId: event.type === "charge.dispute.created" ? (typeof object.charge === "string" ? object.charge : object.charge?.id ?? "") : object.id,
    paymentId: object.metadata?.service_payment_id,
    ...(checkout && object.mode ? { sessionMode: object.mode } : {}),
    ...(subscriptionId ? { subscriptionId } : {}),
    ...(subscriptionRecordId ? { subscriptionRecordId } : {}),
  };
}
