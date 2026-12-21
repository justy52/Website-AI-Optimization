CREATE TABLE "service_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_mode" text NOT NULL,
	"merchant_account_id" text NOT NULL,
	"legal_seller" text,
	"activation_approval_reference" text,
	"workspace_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"website_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"monthly_cents" integer NOT NULL,
	"scope_reference" text NOT NULL,
	"scope_sha256" text NOT NULL,
	"terms_version" text NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"customer_email" text NOT NULL,
	"base_url" text NOT NULL,
	"state" text DEFAULT 'PENDING' NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"customer_id" text,
	"session_id" text,
	"checkout_url" text,
	"attempted_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"subscription_id" text,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"last_paid_at" timestamp with time zone,
	"review_reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_subscriptions_mode" CHECK ("service_subscriptions"."payment_mode" in ('test','live')),
	CONSTRAINT "service_subscriptions_live_identity" CHECK ("service_subscriptions"."payment_mode"<>'live' or ("service_subscriptions"."legal_seller" is not null and "service_subscriptions"."activation_approval_reference" is not null)),
	CONSTRAINT "service_subscriptions_plan" CHECK (("service_subscriptions"."plan"='ESSENTIALS' and "service_subscriptions"."monthly_cents"=75000) or ("service_subscriptions"."plan"='GROWTH' and "service_subscriptions"."monthly_cents"=125000) or ("service_subscriptions"."plan"='PRO' and "service_subscriptions"."monthly_cents"=200000)),
	CONSTRAINT "service_subscriptions_bounds" CHECK ("service_subscriptions"."attempt" between 1 and 50 and "service_subscriptions"."state" in ('PENDING','ACTIVE','PAST_DUE','CANCELED','REVIEW'))
);
--> statement-breakpoint
ALTER TABLE "service_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "service_subscriptions" ADD CONSTRAINT "service_subscriptions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_subscriptions" ADD CONSTRAINT "service_subscriptions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_subscriptions" ADD CONSTRAINT "service_subscriptions_website_client_fk" FOREIGN KEY ("workspace_id","client_id","website_id") REFERENCES "public"."websites"("workspace_id","client_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "service_subscriptions_workspace_id_unique" ON "service_subscriptions" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_subscriptions_scope_unique" ON "service_subscriptions" USING btree ("workspace_id","payment_mode","scope_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "service_subscriptions_provider_unique" ON "service_subscriptions" USING btree ("merchant_account_id","payment_mode","subscription_id");
--> statement-breakpoint
ALTER TABLE service_subscriptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Same boundaries as service orders: members read, owners and admins write, and
-- the signed Stripe webhook may read and update but never create a plan.
CREATE POLICY service_subscriptions_read ON service_subscriptions FOR SELECT USING (workspace_id=public.current_app_workspace_id() AND (public.service_payment_member(false) OR public.service_payment_webhook()));
CREATE POLICY service_subscriptions_insert ON service_subscriptions FOR INSERT WITH CHECK (workspace_id=public.current_app_workspace_id() AND public.service_payment_member(true));
CREATE POLICY service_subscriptions_update ON service_subscriptions FOR UPDATE USING (workspace_id=public.current_app_workspace_id() AND (public.service_payment_member(true) OR public.service_payment_webhook())) WITH CHECK (workspace_id=public.current_app_workspace_id() AND (public.service_payment_member(true) OR public.service_payment_webhook()));
--> statement-breakpoint
-- The signed plan, its price and its merchant never change. A Stripe customer or
-- subscription, once bound, stays bound, and a cancelled plan stays cancelled.
CREATE FUNCTION public.service_subscription_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.id,OLD.workspace_id,OLD.payment_mode,OLD.merchant_account_id,OLD.legal_seller,OLD.activation_approval_reference,OLD.client_id,OLD.website_id,OLD.plan,OLD.monthly_cents,OLD.scope_reference,OLD.scope_sha256,OLD.terms_version,OLD.signed_at,OLD.customer_email,OLD.base_url,OLD.created_by,OLD.created_at)
    IS DISTINCT FROM (NEW.id,NEW.workspace_id,NEW.payment_mode,NEW.merchant_account_id,NEW.legal_seller,NEW.activation_approval_reference,NEW.client_id,NEW.website_id,NEW.plan,NEW.monthly_cents,NEW.scope_reference,NEW.scope_sha256,NEW.terms_version,NEW.signed_at,NEW.customer_email,NEW.base_url,NEW.created_by,NEW.created_at)
    OR (OLD.customer_id IS NOT NULL AND OLD.customer_id IS DISTINCT FROM NEW.customer_id)
    OR (OLD.subscription_id IS NOT NULL AND OLD.subscription_id IS DISTINCT FROM NEW.subscription_id)
    OR NEW.attempt < OLD.attempt
    OR (OLD.state='CANCELED' AND NEW.state<>'CANCELED') THEN
    RAISE EXCEPTION 'Monthly plan identity or cancellation cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER service_subscription_immutable BEFORE UPDATE ON service_subscriptions FOR EACH ROW EXECUTE FUNCTION public.service_subscription_immutable();
--> statement-breakpoint
-- Grant this reviewed table explicitly; never add broad default table grants.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='virelantic_runtime') THEN
    GRANT SELECT,INSERT,UPDATE ON TABLE public.service_subscriptions TO virelantic_runtime;
  END IF;
END $$;
