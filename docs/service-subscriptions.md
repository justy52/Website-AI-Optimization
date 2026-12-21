# Monthly plan billing

Monthly plans (Essentials $750, Growth $1,250, Pro $2,000 a month) are billed by an automatic Stripe card subscription. The customer enters a card once on a Stripe-hosted page and Stripe charges it every month until the plan is stopped.

This sits inside the existing service payment system and keeps its rules: there is no public pay button, an owner or admin records the signed agreement first, and the app only trusts what it reads back from Stripe.

Monthly billing is **off by default**. Deploying this code changes nothing for one-time payments until `SERVICE_SUBSCRIPTIONS_ENABLED=true` is set.

## Turning it on (owner steps)

Do these together. Between step 1 and step 3 the Stripe connection check fails, and no payment page of either kind can be created, because the app requires the webhook's event list to match exactly.

1. **Stripe webhook.** In Stripe, open the live webhook endpoint the app already uses and add these four events to the six it has, for ten in total:
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
2. **Stripe restricted key.** Add Subscriptions (write) to the app's restricted key. The app reads a subscription and sets it to cancel at period end; Checkout creates it. Customers, Checkout Sessions and Webhook Endpoints access is already there for one-time payments. If a card page fails with a permission error, Stripe's request log names the missing permission; add only that one.
3. **App setting.** Set `SERVICE_SUBSCRIPTIONS_ENABLED=true` in the production environment and redeploy.
4. **Terms.** The published service terms cover the audit only. Before selling a plan, have monthly plan terms that state the price, the monthly charge date, and how to cancel. If they carry their own version name, set `SERVICE_SUBSCRIPTIONS_LIVE_TERMS_VERSION` to it; otherwise the existing live terms version is used.
5. On **Service orders**, press **Check Stripe connection**. It confirms the key, account and the ten-event webhook.

To turn monthly billing off again, remove the four events from the webhook and set the switch back to `false`. Existing Stripe subscriptions keep charging; stop them in the app first, or in Stripe.

## Selling a plan

1. The customer signs the plan agreement.
2. On **Service orders**, fill in **Record a signed monthly plan**: client, website, plan, the customer's email, the signing date and the signed file. Only a fingerprint of the file is stored.
3. Press **Open card setup page**. Copy the Stripe page's address from the browser and send it to the customer. The page works for 23 hours. If it expires unused, press the button again for a fresh one.
4. When the customer pays, Stripe tells the app and the plan shows **Active, charged monthly** with the next charge date. The first month is charged immediately.

## What the app shows

| Status | Meaning |
| --- | --- |
| Waiting for the customer's card | Recorded; the customer has not completed the card page. |
| Active, charged monthly | Stripe is charging the card each month. |
| Last charge failed | A monthly charge failed. Stripe retries automatically and the owner gets an email. |
| Cancelled | The subscription has ended. This is final; record a new plan to restart. |
| Needs your review | Stripe reports a status the app does not act on (for example paused). Check it in Stripe. |

**Update from Stripe** re-reads the subscription on request. **Stop this plan** ends future charges: the customer keeps the plan until the end of the month already paid for and is not charged again.

## Safeguards

- The price comes from the published price list (`src/domain/public-site/offers.ts`). The database rejects any other amount for a plan, and the amount cannot be edited after recording.
- A Stripe subscription is accepted only if it is in the right mode, belongs to the customer and record the app created, and has exactly one monthly item at the agreed price in US dollars.
- Each card page attempt has its own Stripe idempotency key, so a retry after a timeout cannot create a second page or a second subscription.
- Webhook messages are verified by signature, recorded once, and never trusted for status: the app re-reads the subscription from Stripe every time.
- The table has forced row-level security with the same member and webhook rules as service orders, and the runtime role cannot delete rows.

## Known limits

- **Refunds and disputes** on monthly charges are not tracked per plan. They appear under Messages from Stripe as needing review, the owner is emailed, and they are handled in Stripe.
- **Plan changes** (for example Growth to Pro) are not automated: stop the old plan and record a new signed one.
- **The 30-day audit credit** toward a plan is not applied automatically. Handle it by hand, for example by refunding $495 of the first monthly charge in Stripe.
- Tax is not calculated by the app.
- Test coverage uses mocked Stripe objects and an embedded Postgres. A real card flow must be confirmed once in Stripe test mode before selling a plan.
