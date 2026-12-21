import { sql } from "drizzle-orm";
import {
  boolean,
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { SCORING_DEFINITION_VERSION } from "@/domain/audits/scoring";
import { PRIORITY_DEFINITION_VERSION } from "@/domain/opportunities/priority";
import { SERVICE_PLAN_DEFINITION_VERSION } from "@/domain/service-plans";
import type { AliasSnapshot, ParsedObservation, ObservationSource } from "@/domain/ai-visibility/model";
import type { OnboardingEvidence, PaymentMode } from "@/domain/payments/policy";

// Queued rows are durable dispatch intents; a lease never authorizes execution.
const workflowDispatchColumns = () => ({
  dispatchAttempts: integer("dispatch_attempts").notNull().default(0),
  dispatchLeaseToken: uuid("dispatch_lease_token"),
  dispatchLeaseUntil: timestamp("dispatch_lease_until", { withTimezone: true }),
  dispatchNextAttemptAt: timestamp("dispatch_next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  dispatchErrorCode: text("dispatch_error_code"),
});

export type ExecutionStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "ROLLED_BACK" | "ROLLBACK_FAILED" | "BLOCKED" | "VERIFYING" | "VERIFIED";

// Anonymous intake is separate from the tenant's sales pipeline. Only a reviewed
// request can be imported by an authenticated owner/admin.
export const publicAuditRequests = pgTable("public_audit_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  nonceHash: text("nonce_hash").notNull(),
  payloadHash: text("payload_hash").notNull(),
  emailHash: text("email_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  retentionUntil: timestamp("retention_until", { withTimezone: true }).default(sql`now() + interval '90 days'`).notNull(),
  state: text("state").default("RECEIVED").notNull(),
  reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  leadId: uuid("lead_id"),
}, table => [
  uniqueIndex("public_audit_requests_nonce_unique").on(table.nonceHash),
  uniqueIndex("public_audit_requests_lead_unique").on(table.leadId),
  index("public_audit_requests_queue").on(table.workspaceId, table.createdAt),
  check("public_audit_requests_state", sql`${table.state} in ('RECEIVED','IMPORTED','DISMISSED')`),
  foreignKey({ columns: [table.workspaceId, table.leadId], foreignColumns: [leads.workspaceId, leads.id], name: "public_audit_requests_tenant_lead_fk" }),
]);

export const publicIntakeDestination = pgTable("public_intake_destination", {
  singleton: boolean("singleton").primaryKey().default(true),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
}, table => [check("public_intake_singleton", sql`${table.singleton} = true`)]);

export const publicIntakeLimits = pgTable("public_intake_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});

export const workspaceRoleEnum = pgEnum("workspace_role", [
  "OWNER",
  "ADMIN",
  "ANALYST",
]);

export const membershipStatusEnum = pgEnum("membership_status", [
  "ACTIVE",
  "INVITED",
  "SUSPENDED",
]);

export const leadStatusEnum = pgEnum("lead_status", [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "AUDIT_OFFERED",
  "AUDIT_PURCHASED",
  "CONVERTED",
  "LOST",
  "DISQUALIFIED",
]);

export const servicePlanEnum = pgEnum("service_plan", [
  "NONE",
  "AUDIT_ONLY",
  "LAUNCH",
  "ESSENTIALS",
  "GROWTH",
  "PRO",
  "CUSTOM",
]);

export const clientStatusEnum = pgEnum("client_status", [
  "ACTIVE",
  "PAUSED",
  "ARCHIVED",
]);

export const monitoringStatusEnum = pgEnum("monitoring_status", [
  "NOT_CONFIGURED",
  "ACTIVE",
  "PAUSED",
  "DEGRADED",
]);

export const integrationStatusEnum = pgEnum("integration_status", [
  "DISCONNECTED",
  "CONNECTED",
  "REVOKED",
  "ERROR",
]);

export const actorTypeEnum = pgEnum("actor_type", ["USER", "AGENT", "SYSTEM"]);

export const auditStatusEnum = pgEnum("audit_status", [
  "DRAFT",
  "QUEUED",
  "RUNNING",
  "REVIEW_REQUIRED",
  "READY_TO_FINALIZE",
  "FINALIZED",
  "FAILED",
  "CANCELED",
]);

export const auditRunStatusEnum = pgEnum("audit_run_status", [
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "PARTIAL",
  "FAILED",
  "CANCELED",
]);

export const auditResultStatusEnum = pgEnum("audit_result_status", [
  "PASS",
  "WARNING",
  "FAIL",
  "ERROR",
  "UNAVAILABLE",
  "NOT_APPLICABLE",
]);

export const auditScoreCategoryEnum = pgEnum("audit_score_category", [
  "websitePerformance",
  "seo",
  "localSearch",
  "conversion",
  "aiReadiness",
  "authority",
]);

export const auditEvidenceTypeEnum = pgEnum("audit_evidence_type", [
  "HTTP_RESPONSE",
  "HTML",
  "HEADER",
  "ROBOTS_TXT",
  "SITEMAP_XML",
  "STRUCTURED_DATA",
  "LINK",
  "TEXT",
  "ERROR",
]);

export const findingSeverityEnum = pgEnum("finding_severity", [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
]);

export const reportStatusEnum = pgEnum("report_status", [
  "DRAFT",
  "FINALIZED",
]);

export const evidenceConfidenceEnum = pgEnum("evidence_confidence", [
  "LOW",
  "MEDIUM",
  "HIGH",
]);

export const opportunityStatusEnum = pgEnum("opportunity_status", [
  "DRAFT",
  "READY",
  "BLOCKED",
  "IN_PROGRESS",
  "COMPLETED",
  "DISMISSED",
  "SUPERSEDED",
]);

export const opportunityPriorityBandEnum = pgEnum("opportunity_priority_band", [
  "Immediate",
  "High",
  "Normal",
  "Backlog",
  "Low",
]);

export const opportunityPlanScopeEnum = pgEnum("opportunity_plan_scope", [
  "INCLUDED",
  "MAY_REQUIRE_ADD_ON",
  "OUT_OF_SCOPE",
]);

export const opportunityDependencyStateEnum = pgEnum(
  "opportunity_dependency_state",
  ["NONE", "HARD_DEPENDENCY"],
);

export const opportunityClientInputStateEnum = pgEnum(
  "opportunity_client_input_state",
  ["NOT_REQUIRED", "REQUIRED", "RECEIVED"],
);

export const opportunityApprovalBlockedStateEnum = pgEnum(
  "opportunity_approval_blocked_state",
  ["NOT_BLOCKED", "AWAITING_APPROVAL"],
);

export const workPlanStatusEnum = pgEnum("work_plan_status", [
  "OPEN",
  "CLOSED",
]);

export const agentPermissionLevelEnum = pgEnum("agent_permission_level", [
  "OBSERVE",
  "PREPARE",
  "EXECUTE",
]);

export const agentRunStatusEnum = pgEnum("agent_run_status", [
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "PARTIAL",
  "FAILED",
  "CANCELED",
  "TIMED_OUT",
  "BUDGET_LIMITED",
  "BLOCKED",
]);

export const agentTriggerTypeEnum = pgEnum("agent_trigger_type", [
  "USER",
  "SCHEDULE",
  "EVENT",
  "ORCHESTRATOR",
]);

export const agentToolCallStatusEnum = pgEnum("agent_tool_call_status", [
  "SUCCEEDED",
  "FAILED",
  "SKIPPED",
  "BUDGET_LIMITED",
]);

export const knowledgeSourceTypeEnum = pgEnum("knowledge_source_type", [
  "WEBSITE_PAGE",
  "ONBOARDING_ANSWER",
  "SERVICE_LIST",
  "SERVICE_AREA",
  "PRICING_STATEMENT",
  "CREDENTIAL_LICENSE",
  "WARRANTY_GUARANTEE",
  "BRAND_GUIDANCE",
  "REFERENCE_MATERIAL",
]);

export const factVerificationStatusEnum = pgEnum("fact_verification_status", [
  "VERIFIED",
  "SOURCE_DERIVED_DRAFT",
  "NEEDS_REVIEW",
  "REJECTED",
]);

export const factSensitivityEnum = pgEnum("fact_sensitivity", [
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
]);

export const claimPolicyRuleTypeEnum = pgEnum("claim_policy_rule_type", [
  "ALLOWED",
  "REQUIRES_APPROVAL",
  "PROHIBITED",
  "REQUIRED_DISCLAIMER",
  "STRICTER_REVIEW",
]);

export const draftArtifactTypeEnum = pgEnum("draft_artifact_type", [
  "METADATA_PROPOSAL",
  "EXISTING_PAGE_OPTIMIZATION_PROPOSAL",
  "INTERNAL_LINK_PROPOSAL",
  "SCHEMA_PROPOSAL",
  "CONTENT_BRIEF",
  "CONTENT_DRAFT",
  "CLIENT_MESSAGE_DRAFT",
  "REPORT_SECTION",
  "OTHER",
]);

export const draftArtifactStatusEnum = pgEnum("draft_artifact_status", [
  "DRAFT",
  "AWAITING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "SUPERSEDED",
]);

export const approvalRequestStatusEnum = pgEnum("approval_request_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CHANGES_REQUESTED",
  "EXPIRED",
  "CANCELED",
]);

export const approvalDecisionEnum = pgEnum("approval_decision", [
  "APPROVED_UNCHANGED",
  "APPROVED_MINOR_EDIT",
  "APPROVED_MAJOR_EDIT",
  "REJECTED",
  "CHANGES_REQUESTED",
]);

export const riskLevelEnum = pgEnum("risk_level", [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);

export const operationalNotificationStatusEnum = pgEnum(
  "operational_notification_status",
  ["UNREAD", "READ", "ARCHIVED"],
);

export const integrationOAuthStateStatusEnum = pgEnum(
  "integration_oauth_state_status",
  ["PENDING", "CONSUMED", "EXPIRED", "FAILED"],
);

export const integrationSecretTypeEnum = pgEnum("integration_secret_type", [
  "OAUTH_TOKEN",
]);

export const searchConsolePropertyTypeEnum = pgEnum(
  "search_console_property_type",
  ["URL_PREFIX", "DOMAIN", "UNKNOWN"],
);

export const monitoringRunStatusEnum = pgEnum("monitoring_run_status", [
  "QUEUED",
  "RUNNING",
  "SUCCEEDED",
  "PARTIAL",
  "FAILED",
  "CANCELED",
  "TIMED_OUT",
  "BUDGET_LIMITED",
]);

export const monitoringTriggerTypeEnum = pgEnum("monitoring_trigger_type", [
  "SCHEDULE",
  "MANUAL",
  "SYSTEM",
]);

export const monitoringObservationStatusEnum = pgEnum(
  "monitoring_observation_status",
  ["PASS", "WARNING", "FAIL", "ERROR", "UNAVAILABLE", "NOT_APPLICABLE"],
);

export const monthlyCycleStatusEnum = pgEnum("monthly_cycle_status", [
  "OPEN",
  "IN_PROGRESS",
  "REVIEW_REQUIRED",
  "READY_TO_CLOSE",
  "CLOSED",
  "CANCELED",
]);

export const monthlyCycleCreationSourceEnum = pgEnum(
  "monthly_cycle_creation_source",
  ["MANUAL", "SYSTEM"],
);

export const monthlyDeliverableTypeEnum = pgEnum("monthly_deliverable_type", [
  "WEBSITE_HEALTH",
  "SEARCH_CONSOLE",
  "COMPETITOR_REVIEW",
  "AI_READINESS_RECHECK",
  "OBSERVED_AI_VISIBILITY",
  "MAJOR_CONTENT_ASSET",
  "EXISTING_PAGE_OPTIMIZATION",
  "MONTHLY_REPORT",
  "QUARTERLY_STRATEGY",
]);

export const monthlyDeliverableStatusEnum = pgEnum(
  "monthly_deliverable_status",
  [
    "NOT_STARTED",
    "IN_PROGRESS",
    "BLOCKED",
    "READY_FOR_REVIEW",
    "COMPLETE",
    "UNAVAILABLE",
    "NOT_APPLICABLE",
    "WAIVED",
  ],
);

export const monthlyWorkItemStatusEnum = pgEnum("monthly_work_item_status", [
  "SELECTED",
  "IN_PROGRESS",
  "BLOCKED",
  "REMOVED",
  "COMPLETED",
]);

export const monthlyWorkCompletionStateEnum = pgEnum(
  "monthly_work_completion_state",
  [
    "NOT_STARTED",
    "DRAFT_PREPARED",
    "APPROVED_FOR_MANUAL_IMPLEMENTATION",
    "IMPLEMENTED_UNVERIFIED",
    "VERIFIED",
    "VERIFICATION_WARNING",
    "VERIFICATION_FAILED",
    "UNAVAILABLE",
  ],
);

export const implementationVerificationStatusEnum = pgEnum(
  "implementation_verification_status",
  [
    "IMPLEMENTED_UNVERIFIED",
    "VERIFIED",
    "VERIFICATION_WARNING",
    "VERIFICATION_FAILED",
    "UNAVAILABLE",
  ],
);

export const monthlyReportStatusEnum = pgEnum("monthly_report_status", [
  "DRAFT",
  "FINALIZED",
]);

function createdAt() {
  return timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
}

function updatedAt() {
  return timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
}

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const authRateLimits = pgTable("auth_rate_limits", {
  id: text("id").primaryKey(), key: text("key").notNull().unique(),
  count: integer("count").notNull(), lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const authSchema = {
  user,
  session,
  account,
  verification,
  rateLimit: authRateLimits,
};

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletionPendingAt: timestamp("deletion_pending_at", { withTimezone: true }),
  },
  (table) => [uniqueIndex("workspaces_slug_unique").on(table.slug)],
);

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: workspaceRoleEnum("role").notNull(),
    status: membershipStatusEnum("status").notNull().default("ACTIVE"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.userId],
      name: "workspace_memberships_pk",
    }),
    index("workspace_memberships_user_id_idx").on(table.userId),
  ],
);

export const servicePlanDefinitions = pgTable(
  "service_plan_definitions",
  {
    version: text("version")
      .notNull()
      .default(SERVICE_PLAN_DEFINITION_VERSION),
    plan: servicePlanEnum("plan").notNull(),
    displayName: text("display_name").notNull(),
    monthlyPriceCents: integer("monthly_price_cents"),
    entitlements: jsonb("entitlements")
      .$type<Record<string, unknown>>()
      .notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.version, table.plan],
      name: "service_plan_definitions_pk",
    }),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    status: leadStatusEnum("status").notNull().default("NEW"),
    source: text("source"),
    companyName: text("company_name").notNull(),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    websiteUrl: text("website_url"),
    notes: text("notes"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("leads_workspace_id_id_unique").on(table.workspaceId, table.id),
    index("leads_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    sourceLeadId: uuid("source_lead_id"),
    name: text("name").notNull(),
    servicePlan: servicePlanEnum("service_plan").notNull().default("NONE"),
    servicePlanVersion: text("service_plan_version")
      .notNull()
      .default(SERVICE_PLAN_DEFINITION_VERSION),
    status: clientStatusEnum("status").notNull().default("ACTIVE"),
    primaryConversionActions: jsonb("primary_conversion_actions")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    businessFactsStatus: text("business_facts_status")
      .notNull()
      .default("NOT_CONFIGURED"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("clients_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("clients_workspace_source_lead_unique").on(
      table.workspaceId,
      table.sourceLeadId,
    ),
    index("clients_workspace_status_idx").on(table.workspaceId, table.status),
    foreignKey({
      columns: [table.workspaceId, table.sourceLeadId],
      foreignColumns: [leads.workspaceId, leads.id],
      name: "clients_source_lead_workspace_fk",
    }).onDelete("restrict"),
  ],
);

export const websites = pgTable(
  "websites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    displayName: text("display_name").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    domain: text("domain").notNull(),
    authorizationScope: jsonb("authorization_scope")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    monitoringStatus: monitoringStatusEnum("monitoring_status")
      .notNull()
      .default("NOT_CONFIGURED"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("websites_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("websites_workspace_client_id_unique").on(
      table.workspaceId,
      table.clientId,
      table.id,
    ),
    uniqueIndex("websites_workspace_domain_unique").on(
      table.workspaceId,
      table.domain,
    ),
    index("websites_workspace_client_idx").on(table.workspaceId, table.clientId),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "websites_client_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const audits = pgTable(
  "audits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    websiteId: uuid("website_id").notNull(),
    title: text("title").notNull(),
    status: auditStatusEnum("status").notNull().default("DRAFT"),
    scoringDefinitionVersion: text("scoring_definition_version")
      .notNull()
      .default(SCORING_DEFINITION_VERSION),
    checkCatalogVersion: text("check_catalog_version")
      .notNull()
      .default(SCORING_DEFINITION_VERSION),
    startedByUserId: text("started_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedByUserId: text("finalized_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("audits_workspace_id_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("audits_workspace_id_website_id_unique").on(
      table.workspaceId,
      table.id,
      table.websiteId,
    ),
    index("audits_workspace_status_idx").on(table.workspaceId, table.status),
    index("audits_workspace_website_idx").on(
      table.workspaceId,
      table.websiteId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.id],
      name: "audits_website_workspace_fk",
    }).onDelete("restrict"),
  ],
);

export const auditRuns = pgTable(
  "audit_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    status: auditRunStatusEnum("status").notNull().default("QUEUED"),
    scoringDefinitionVersion: text("scoring_definition_version")
      .notNull()
      .default(SCORING_DEFINITION_VERSION),
    checkCatalogVersion: text("check_catalog_version")
      .notNull()
      .default(SCORING_DEFINITION_VERSION),
    collectorVersion: text("collector_version")
      .notNull()
      .default("phase1-deterministic-v1.0"),
    overallScore: integer("overall_score"),
    provisional: boolean("provisional").notNull().default(true),
    evidenceCoverageBasisPoints: integer("evidence_coverage_basis_points")
      .notNull()
      .default(0),
    errorSummary: text("error_summary"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("audit_runs_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("audit_runs_workspace_id_id_audit_id_unique").on(
      table.workspaceId,
      table.id,
      table.auditId,
    ),
    index("audit_runs_workspace_audit_idx").on(
      table.workspaceId,
      table.auditId,
    ),
    index("audit_runs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    foreignKey({
      columns: [table.workspaceId, table.auditId, table.websiteId],
      foreignColumns: [audits.workspaceId, audits.id, audits.websiteId],
      name: "audit_runs_audit_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const auditEvidence = pgTable(
  "audit_evidence",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditRunId: uuid("audit_run_id").notNull(),
    checkKey: text("check_key"),
    evidenceType: auditEvidenceTypeEnum("evidence_type").notNull(),
    sourceUrl: text("source_url"),
    sourceLabel: text("source_label").notNull(),
    httpStatus: integer("http_status"),
    contentHash: text("content_hash"),
    excerpt: text("excerpt"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    collectedAt: timestamp("collected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("audit_evidence_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("audit_evidence_workspace_run_idx").on(
      table.workspaceId,
      table.auditRunId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId],
      foreignColumns: [auditRuns.workspaceId, auditRuns.id],
      name: "audit_evidence_run_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const auditCheckResults = pgTable(
  "audit_check_results",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    auditRunId: uuid("audit_run_id").notNull(),
    checkKey: text("check_key").notNull(),
    checkVersion: text("check_version").notNull(),
    category: auditScoreCategoryEnum("category").notNull(),
    status: auditResultStatusEnum("status").notNull(),
    severity: findingSeverityEnum("severity"),
    evidenceConfidence: evidenceConfidenceEnum("evidence_confidence")
      .notNull()
      .default("LOW"),
    maxPenaltyWeight: integer("max_penalty_weight").notNull(),
    reason: text("reason").notNull(),
    evidenceRefs: jsonb("evidence_refs").$type<string[]>().notNull().default([]),
    observedValue: jsonb("observed_value")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("audit_check_results_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("audit_check_results_workspace_full_unique").on(
      table.workspaceId,
      table.id,
      table.auditRunId,
      table.auditId,
    ),
    uniqueIndex("audit_check_results_workspace_run_check_unique").on(
      table.workspaceId,
      table.auditRunId,
      table.checkKey,
    ),
    index("audit_check_results_workspace_audit_idx").on(
      table.workspaceId,
      table.auditId,
    ),
    index("audit_check_results_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId, table.auditId],
      foreignColumns: [
        auditRuns.workspaceId,
        auditRuns.id,
        auditRuns.auditId,
      ],
      name: "audit_check_results_run_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const auditCategoryScores = pgTable(
  "audit_category_scores",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditRunId: uuid("audit_run_id").notNull(),
    category: auditScoreCategoryEnum("category").notNull(),
    score: integer("score"),
    evidenceCoverageBasisPoints: integer("evidence_coverage_basis_points")
      .notNull()
      .default(0),
    lowCoverage: boolean("low_coverage").notNull().default(true),
    applicableMaxPenalty: integer("applicable_max_penalty").notNull(),
    availableMaxPenalty: integer("available_max_penalty").notNull(),
    actualPenaltyBasisPoints: integer("actual_penalty_basis_points").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.auditRunId, table.category],
      name: "audit_category_scores_pk",
    }),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId],
      foreignColumns: [auditRuns.workspaceId, auditRuns.id],
      name: "audit_category_scores_run_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const auditFindings = pgTable(
  "audit_findings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    auditRunId: uuid("audit_run_id").notNull(),
    checkResultId: uuid("check_result_id").notNull(),
    checkKey: text("check_key").notNull(),
    severity: findingSeverityEnum("severity").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    evidenceRefs: jsonb("evidence_refs").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("audit_findings_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("audit_findings_workspace_full_unique").on(
      table.workspaceId,
      table.id,
      table.auditRunId,
      table.auditId,
      table.checkKey,
    ),
    uniqueIndex("audit_findings_workspace_run_check_unique").on(
      table.workspaceId,
      table.auditRunId,
      table.checkKey,
    ),
    index("audit_findings_workspace_audit_idx").on(
      table.workspaceId,
      table.auditId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.checkResultId],
      foreignColumns: [auditCheckResults.workspaceId, auditCheckResults.id],
      name: "audit_findings_check_result_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const auditSnapshots = pgTable(
  "audit_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    auditRunId: uuid("audit_run_id").notNull(),
    scoringDefinitionVersion: text("scoring_definition_version").notNull(),
    checkCatalogVersion: text("check_catalog_version").notNull(),
    snapshot: jsonb("snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    snapshotHash: text("snapshot_hash").notNull(),
    finalizedAt: timestamp("finalized_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("audit_snapshots_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("audit_snapshots_workspace_audit_unique").on(
      table.workspaceId,
      table.auditId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId, table.auditId],
      foreignColumns: [
        auditRuns.workspaceId,
        auditRuns.id,
        auditRuns.auditId,
      ],
      name: "audit_snapshots_run_workspace_fk",
    }).onDelete("restrict"),
  ],
);

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    sourceAuditId: uuid("source_audit_id").notNull(),
    sourceAuditRunId: uuid("source_audit_run_id").notNull(),
    sourceFindingId: uuid("source_finding_id"),
    sourceCheckResultId: uuid("source_check_result_id").notNull(),
    sourceCheckKey: text("source_check_key").notNull(),
    sourceCheckVersion: text("source_check_version").notNull(),
    sourceResultStatus: auditResultStatusEnum("source_result_status").notNull(),
    sourceSeverity: findingSeverityEnum("source_severity").notNull(),
    sourceEvidenceRefs: jsonb("source_evidence_refs")
      .$type<string[]>()
      .notNull()
      .default([]),
    evidenceConfidence: evidenceConfidenceEnum("evidence_confidence").notNull(),
    category: auditScoreCategoryEnum("category").notNull(),
    normalizedRemediationFamily: text("normalized_remediation_family").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    recommendedAction: text("recommended_action").notNull(),
    status: opportunityStatusEnum("status").notNull().default("DRAFT"),
    priorityDefinitionVersion: text("priority_definition_version")
      .notNull()
      .default(PRIORITY_DEFINITION_VERSION),
    impact: integer("impact").notNull(),
    confidence: integer("confidence").notNull(),
    urgency: integer("urgency").notNull(),
    strategicFit: integer("strategic_fit").notNull(),
    planFit: integer("plan_fit").notNull(),
    staleness: integer("staleness").notNull().default(0),
    effort: integer("effort").notNull(),
    dependencyState: opportunityDependencyStateEnum("dependency_state")
      .notNull()
      .default("NONE"),
    clientInputState: opportunityClientInputStateEnum("client_input_state")
      .notNull()
      .default("NOT_REQUIRED"),
    approvalBlockedState: opportunityApprovalBlockedStateEnum(
      "approval_blocked_state",
    )
      .notNull()
      .default("NOT_BLOCKED"),
    basePriority: integer("base_priority").notNull(),
    modifiers: jsonb("modifiers")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    finalPriority: integer("final_priority").notNull(),
    priorityBand: opportunityPriorityBandEnum("priority_band").notNull(),
    priorityReasons: jsonb("priority_reasons")
      .$type<string[]>()
      .notNull()
      .default([]),
    planScope: opportunityPlanScopeEnum("plan_scope").notNull(),
    ownerUserId: text("owner_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    immediateAttention: boolean("immediate_attention").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("opportunities_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("opportunities_workspace_client_id_unique").on(
      table.workspaceId,
      table.clientId,
      table.id,
    ),
    uniqueIndex("opportunities_open_equivalent_unique")
      .on(
        table.workspaceId,
        table.websiteId,
        table.sourceCheckKey,
        table.normalizedRemediationFamily,
      )
      .where(
        sql`${table.status} in ('DRAFT', 'READY', 'BLOCKED', 'IN_PROGRESS')`,
      ),
    index("opportunities_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("opportunities_workspace_priority_idx").on(
      table.workspaceId,
      table.priorityBand,
      table.finalPriority,
    ),
    index("opportunities_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
    ),
    index("opportunities_workspace_website_idx").on(
      table.workspaceId,
      table.websiteId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "opportunities_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "opportunities_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.sourceAuditId],
      foreignColumns: [audits.workspaceId, audits.id],
      name: "opportunities_audit_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [
        table.workspaceId,
        table.sourceAuditRunId,
        table.sourceAuditId,
      ],
      foreignColumns: [
        auditRuns.workspaceId,
        auditRuns.id,
        auditRuns.auditId,
      ],
      name: "opportunities_audit_run_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [
        table.workspaceId,
        table.sourceFindingId,
        table.sourceAuditRunId,
        table.sourceAuditId,
        table.sourceCheckKey,
      ],
      foreignColumns: [
        auditFindings.workspaceId,
        auditFindings.id,
        auditFindings.auditRunId,
        auditFindings.auditId,
        auditFindings.checkKey,
      ],
      name: "opportunities_finding_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [
        table.workspaceId,
        table.sourceCheckResultId,
        table.sourceAuditRunId,
        table.sourceAuditId,
      ],
      foreignColumns: [
        auditCheckResults.workspaceId,
        auditCheckResults.id,
        auditCheckResults.auditRunId,
        auditCheckResults.auditId,
      ],
      name: "opportunities_check_result_workspace_fk",
    }).onDelete("restrict"),
    check("opportunities_impact_check", sql`${table.impact} BETWEEN 0 AND 5`),
    check(
      "opportunities_confidence_check",
      sql`${table.confidence} BETWEEN 0 AND 5`,
    ),
    check("opportunities_urgency_check", sql`${table.urgency} BETWEEN 0 AND 5`),
    check(
      "opportunities_strategic_fit_check",
      sql`${table.strategicFit} BETWEEN 0 AND 5`,
    ),
    check("opportunities_plan_fit_check", sql`${table.planFit} BETWEEN 0 AND 5`),
    check(
      "opportunities_staleness_check",
      sql`${table.staleness} BETWEEN 0 AND 5`,
    ),
    check("opportunities_effort_check", sql`${table.effort} BETWEEN 1 AND 5`),
    check(
      "opportunities_base_priority_check",
      sql`${table.basePriority} BETWEEN 0 AND 100`,
    ),
    check(
      "opportunities_final_priority_check",
      sql`${table.finalPriority} BETWEEN 0 AND 100`,
    ),
  ],
);

export const workPlanCycles = pgTable(
  "work_plan_cycles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    title: text("title").notNull(),
    status: workPlanStatusEnum("status").notNull().default("OPEN"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("work_plan_cycles_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("work_plan_cycles_workspace_client_id_unique").on(
      table.workspaceId,
      table.clientId,
      table.id,
    ),
    uniqueIndex("work_plan_cycles_open_client_unique")
      .on(table.workspaceId, table.clientId)
      .where(sql`${table.status} = 'OPEN'`),
    index("work_plan_cycles_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "work_plan_cycles_client_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const workPlanItems = pgTable(
  "work_plan_items",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    workPlanCycleId: uuid("work_plan_cycle_id").notNull(),
    opportunityId: uuid("opportunity_id").notNull(),
    selectedByUserId: text("selected_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    selectedAt: timestamp("selected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    notes: text("notes"),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.workPlanCycleId, table.opportunityId],
      name: "work_plan_items_pk",
    }),
    index("work_plan_items_workspace_opportunity_idx").on(
      table.workspaceId,
      table.opportunityId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.workPlanCycleId],
      foreignColumns: [
        workPlanCycles.workspaceId,
        workPlanCycles.clientId,
        workPlanCycles.id,
      ],
      name: "work_plan_items_cycle_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "work_plan_items_opportunity_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const agentDefinitions = pgTable(
  "agent_definitions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    version: text("version").notNull(),
    name: text("name").notNull(),
    capabilityType: text("capability_type").notNull(),
    defaultPermissionLevel: agentPermissionLevelEnum("default_permission_level")
      .notNull(),
    allowedToolKeys: jsonb("allowed_tool_keys").$type<string[]>().notNull(),
    defaultTimeoutSeconds: integer("default_timeout_seconds").notNull(),
    budgetLimits: jsonb("budget_limits")
      .$type<Record<string, unknown>>()
      .notNull(),
    outputSchemaVersion: text("output_schema_version").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("agent_definitions_key_version_unique").on(
      table.key,
      table.version,
    ),
    index("agent_definitions_enabled_idx").on(table.enabled),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentDefinitionId: uuid("agent_definition_id").references(
      () => agentDefinitions.id,
      { onDelete: "restrict" },
    ),
    clientId: uuid("client_id"),
    websiteId: uuid("website_id"),
    auditId: uuid("audit_id"),
    opportunityId: uuid("opportunity_id"),
    workPlanCycleId: uuid("work_plan_cycle_id"),
    parentRunId: uuid("parent_run_id"),
    triggerType: agentTriggerTypeEnum("trigger_type").notNull(),
    agentKey: text("agent_key").notNull(),
    agentVersion: text("agent_version").notNull(),
    permissionLevel: agentPermissionLevelEnum("permission_level").notNull(),
    status: agentRunStatusEnum("status").notNull().default("QUEUED"),
    inputSummary: jsonb("input_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    evidenceRefs: jsonb("evidence_refs").$type<string[]>().notNull().default([]),
    allowedToolSnapshot: jsonb("allowed_tool_snapshot")
      .$type<string[]>()
      .notNull()
      .default([]),
    budgetSnapshot: jsonb("budget_snapshot")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    timeoutSeconds: integer("timeout_seconds").notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    promptTemplateVersion: text("prompt_template_version").notNull(),
    outputSchemaVersion: text("output_schema_version").notNull(),
    structuredOutput: jsonb("structured_output")
      .$type<Record<string, unknown>>(),
    outputRef: text("output_ref"),
    rationale: text("rationale"),
    confidence: evidenceConfidenceEnum("confidence"),
    source: text("source"),
    nextAction: text("next_action"),
    estimatedToolCalls: integer("estimated_tool_calls").notNull().default(0),
    actualToolCalls: integer("actual_tool_calls").notNull().default(0),
    estimatedModelCalls: integer("estimated_model_calls").notNull().default(0),
    actualModelCalls: integer("actual_model_calls").notNull().default(0),
    estimatedInputTokens: integer("estimated_input_tokens").notNull().default(0),
    actualInputTokens: integer("actual_input_tokens").notNull().default(0),
    estimatedOutputTokens: integer("estimated_output_tokens").notNull().default(0),
    actualOutputTokens: integer("actual_output_tokens").notNull().default(0),
    estimatedTotalTokens: integer("estimated_total_tokens").notNull().default(0),
    actualTotalTokens: integer("actual_total_tokens").notNull().default(0),
    estimatedCostCents: integer("estimated_cost_cents").notNull().default(0),
    actualCostCents: integer("actual_cost_cents").notNull().default(0),
    modelGenerationId: text("model_generation_id"),
    providerMetadata: jsonb("provider_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    errorCode: text("error_code"),
    errorSummary: text("error_summary"),
    retryCount: integer("retry_count").notNull().default(0),
    idempotencyKey: text("idempotency_key").notNull(),
    workflowRunId: text("workflow_run_id"),
    ...workflowDispatchColumns(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("agent_runs_dispatch_due").on(table.dispatchNextAttemptAt, table.createdAt).where(sql`${table.status}='QUEUED' and ${table.startedAt} is null and ${table.completedAt} is null`),
    uniqueIndex("agent_runs_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("agent_runs_workspace_idempotency_unique").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    index("agent_runs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("agent_runs_workspace_opportunity_idx").on(
      table.workspaceId,
      table.opportunityId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "agent_runs_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "agent_runs_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.auditId],
      foreignColumns: [audits.workspaceId, audits.id],
      name: "agent_runs_audit_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "agent_runs_opportunity_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.workPlanCycleId],
      foreignColumns: [
        workPlanCycles.workspaceId,
        workPlanCycles.clientId,
        workPlanCycles.id,
      ],
      name: "agent_runs_work_plan_cycle_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.parentRunId],
      foreignColumns: [table.workspaceId, table.id],
      name: "agent_runs_parent_workspace_fk",
    }).onDelete("restrict"),
    check("agent_runs_timeout_positive_check", sql`${table.timeoutSeconds} > 0`),
  ],
);

export const agentToolCalls = pgTable(
  "agent_tool_calls",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentRunId: uuid("agent_run_id").notNull(),
    toolKey: text("tool_key").notNull(),
    toolVersion: text("tool_version").notNull(),
    permissionLevel: agentPermissionLevelEnum("permission_level").notNull(),
    targetSummary: jsonb("target_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    inputSummary: jsonb("input_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    outputSummary: jsonb("output_summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: agentToolCallStatusEnum("status").notNull(),
    costCents: integer("cost_cents").notNull().default(0),
    externalRequestId: text("external_request_id"),
    errorSummary: text("error_summary"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("agent_tool_calls_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("agent_tool_calls_workspace_run_idx").on(
      table.workspaceId,
      table.agentRunId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.agentRunId],
      foreignColumns: [agentRuns.workspaceId, agentRuns.id],
      name: "agent_tool_calls_run_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const clientKnowledgeSources = pgTable(
  "client_knowledge_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id"),
    sourceType: knowledgeSourceTypeEnum("source_type").notNull(),
    title: text("title").notNull(),
    sourceUrl: text("source_url"),
    sourceRef: text("source_ref"),
    excerpt: text("excerpt"),
    verificationStatus: factVerificationStatusEnum("verification_status")
      .notNull()
      .default("NEEDS_REVIEW"),
    approvedByUserId: text("approved_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    sensitivity: factSensitivityEnum("sensitivity").notNull().default("PUBLIC"),
    effectiveAt: timestamp("effective_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("client_knowledge_sources_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("client_knowledge_sources_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "client_knowledge_sources_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "client_knowledge_sources_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const businessFacts = pgTable(
  "business_facts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id"),
    knowledgeSourceId: uuid("knowledge_source_id"),
    factType: text("fact_type").notNull(),
    value: text("value").notNull(),
    structuredValue: jsonb("structured_value")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sourceReference: text("source_reference").notNull(),
    verificationStatus: factVerificationStatusEnum("verification_status")
      .notNull()
      .default("NEEDS_REVIEW"),
    approvedByUserId: text("approved_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    sensitivity: factSensitivityEnum("sensitivity").notNull().default("PUBLIC"),
    effectiveAt: timestamp("effective_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("business_facts_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("business_facts_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "business_facts_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "business_facts_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.knowledgeSourceId],
      foreignColumns: [
        clientKnowledgeSources.workspaceId,
        clientKnowledgeSources.id,
      ],
      name: "business_facts_knowledge_source_workspace_fk",
    }).onDelete("restrict"),
  ],
);

export const claimPolicies = pgTable(
  "claim_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    ruleType: claimPolicyRuleTypeEnum("rule_type").notNull(),
    claimCategory: text("claim_category").notNull(),
    rule: text("rule").notNull(),
    requiredDisclaimer: text("required_disclaimer"),
    active: boolean("active").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("claim_policies_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("claim_policies_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "claim_policies_client_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const draftArtifacts = pgTable(
  "draft_artifacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id"),
    opportunityId: uuid("opportunity_id"),
    artifactType: draftArtifactTypeEnum("artifact_type").notNull(),
    artifactVersion: integer("artifact_version").notNull(),
    status: draftArtifactStatusEnum("status").notNull().default("DRAFT"),
    preparedByAgentRunId: uuid("prepared_by_agent_run_id"),
    sourceEvidenceRefs: jsonb("source_evidence_refs")
      .$type<string[]>()
      .notNull()
      .default([]),
    structuredProposal: jsonb("structured_proposal")
      .$type<Record<string, unknown>>()
      .notNull(),
    renderedPreview: text("rendered_preview").notNull(),
    factualBasisRefs: jsonb("factual_basis_refs")
      .$type<string[]>()
      .notNull()
      .default([]),
    riskLevel: riskLevelEnum("risk_level").notNull().default("LOW"),
    contentHash: text("content_hash").notNull(),
    supersedesArtifactId: uuid("supersedes_artifact_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("draft_artifacts_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("draft_artifacts_workspace_version_unique").on(
      table.workspaceId,
      table.id,
      table.artifactVersion,
    ),
    index("draft_artifacts_workspace_opportunity_idx").on(
      table.workspaceId,
      table.opportunityId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "draft_artifacts_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "draft_artifacts_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "draft_artifacts_opportunity_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.preparedByAgentRunId],
      foreignColumns: [agentRuns.workspaceId, agentRuns.id],
      name: "draft_artifacts_agent_run_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.supersedesArtifactId],
      foreignColumns: [table.workspaceId, table.id],
      name: "draft_artifacts_supersedes_workspace_fk",
    }).onDelete("restrict"),
    check(
      "draft_artifacts_artifact_version_positive_check",
      sql`${table.artifactVersion} > 0`,
    ),
  ],
);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id"),
    websiteId: uuid("website_id"),
    opportunityId: uuid("opportunity_id"),
    requestType: text("request_type").notNull(),
    targetType: text("target_type").notNull(),
    targetArtifactId: uuid("target_artifact_id").notNull(),
    targetArtifactVersion: integer("target_artifact_version").notNull(),
    riskLevel: riskLevelEnum("risk_level").notNull(),
    requestedByUserId: text("requested_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    requestedByAgentRunId: uuid("requested_by_agent_run_id"),
    status: approvalRequestStatusEnum("status").notNull().default("PENDING"),
    decision: approvalDecisionEnum("decision"),
    approverUserId: text("approver_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    decisionComments: text("decision_comments"),
    decisionReasonCategory: text("decision_reason_category"),
    immutableSummary: jsonb("immutable_summary")
      .$type<Record<string, unknown>>()
      .notNull(),
    proposedExternalExecution: boolean("proposed_external_execution")
      .notNull()
      .default(false),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("approval_requests_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("approval_requests_one_pending_artifact_version_unique")
      .on(table.workspaceId, table.targetArtifactId, table.targetArtifactVersion)
      .where(sql`${table.status} = 'PENDING'`),
    index("approval_requests_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("approval_requests_workspace_opportunity_idx").on(
      table.workspaceId,
      table.opportunityId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "approval_requests_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "approval_requests_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "approval_requests_opportunity_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [
        table.workspaceId,
        table.targetArtifactId,
        table.targetArtifactVersion,
      ],
      foreignColumns: [
        draftArtifacts.workspaceId,
        draftArtifacts.id,
        draftArtifacts.artifactVersion,
      ],
      name: "approval_requests_artifact_version_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.requestedByAgentRunId],
      foreignColumns: [agentRuns.workspaceId, agentRuns.id],
      name: "approval_requests_agent_run_workspace_fk",
    }).onDelete("restrict"),
    check(
      "approval_requests_no_external_execute_phase3_check",
      sql`${table.proposedExternalExecution} = false`,
    ),
  ],
);

export const operationalNotifications = pgTable(
  "operational_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    severity: riskLevelEnum("severity").notNull().default("LOW"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    resourceType: text("resource_type"),
    resourceId: text("resource_id"),
    status: operationalNotificationStatusEnum("status")
      .notNull()
      .default("UNREAD"),
    createdAt: createdAt(),
    readAt: timestamp("read_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("operational_notifications_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("operational_notifications_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    index("operational_notifications_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    auditId: uuid("audit_id").notNull(),
    auditRunId: uuid("audit_run_id").notNull(),
    auditSnapshotId: uuid("audit_snapshot_id"),
    status: reportStatusEnum("status").notNull().default("DRAFT"),
    title: text("title").notNull(),
    executiveSummary: text("executive_summary").notNull(),
    methodologyVersion: text("methodology_version").notNull(),
    reportData: jsonb("report_data")
      .$type<Record<string, unknown>>()
      .notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedByUserId: text("finalized_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("reports_workspace_id_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("reports_workspace_audit_unique").on(
      table.workspaceId,
      table.auditId,
    ),
    index("reports_workspace_audit_idx").on(table.workspaceId, table.auditId),
    index("reports_workspace_status_idx").on(table.workspaceId, table.status),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId, table.auditId],
      foreignColumns: [
        auditRuns.workspaceId,
        auditRuns.id,
        auditRuns.auditId,
      ],
      name: "reports_run_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.auditSnapshotId],
      foreignColumns: [auditSnapshots.workspaceId, auditSnapshots.id],
      name: "reports_snapshot_workspace_fk",
    }).onDelete("restrict"),
  ],
);

export const approvalPolicies = pgTable(
  "approval_policies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    version: integer("version").notNull().default(1),
    defaultRules: jsonb("default_rules").$type<Record<string, unknown>>().notNull(),
    executionAllowlist: jsonb("execution_allowlist")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("approval_policies_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("approval_policies_workspace_active_idx").on(
      table.workspaceId,
      table.active,
    ),
  ],
);

export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id"),
    websiteId: uuid("website_id"),
    provider: text("provider").notNull(),
    connectionType: text("connection_type").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    status: integrationStatusEnum("status").notNull().default("DISCONNECTED"),
    secretRef: text("secret_ref"),
    keyVersion: text("key_version"),
    tokenMetadata: jsonb("token_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    lastErrorSummary: text("last_error_summary"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("integration_connections_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("integration_connections_workspace_provider_idx").on(
      table.workspaceId,
      table.provider,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "integration_connections_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.id],
      name: "integration_connections_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const integrationOAuthStates = pgTable(
  "integration_oauth_states",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    provider: text("provider").notNull(),
    stateHash: text("state_hash").notNull(),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    redirectPath: text("redirect_path"),
    status: integrationOAuthStateStatusEnum("status")
      .notNull()
      .default("PENDING"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("integration_oauth_states_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("integration_oauth_states_state_hash_unique").on(
      table.stateHash,
    ),
    index("integration_oauth_states_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.expiresAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "integration_oauth_states_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const integrationSecrets = pgTable(
  "integration_secrets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    integrationConnectionId: uuid("integration_connection_id").notNull(),
    secretType: integrationSecretTypeEnum("secret_type").notNull(),
    algorithm: text("algorithm").notNull(),
    keyVersion: text("key_version").notNull(),
    nonce: text("nonce").notNull(),
    ciphertext: text("ciphertext").notNull(),
    authTag: text("auth_tag").notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("integration_secrets_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("integration_secrets_connection_type_unique").on(
      table.workspaceId,
      table.integrationConnectionId,
      table.secretType,
    ),
    foreignKey({
      columns: [table.workspaceId, table.integrationConnectionId],
      foreignColumns: [integrationConnections.workspaceId, integrationConnections.id],
      name: "integration_secrets_connection_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const searchConsoleProperties = pgTable(
  "search_console_properties",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    integrationConnectionId: uuid("integration_connection_id").notNull(),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    propertyUrl: text("property_url").notNull(),
    propertyType: searchConsolePropertyTypeEnum("property_type")
      .notNull()
      .default("UNKNOWN"),
    permissionLevel: text("permission_level"),
    verifiedSiteMatch: boolean("verified_site_match").notNull().default(false),
    selected: boolean("selected").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("search_console_properties_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("search_console_properties_connection_property_unique").on(
      table.workspaceId,
      table.integrationConnectionId,
      table.propertyUrl,
    ),
    index("search_console_properties_workspace_website_idx").on(
      table.workspaceId,
      table.websiteId,
      table.selected,
    ),
    foreignKey({
      columns: [table.workspaceId, table.integrationConnectionId],
      foreignColumns: [integrationConnections.workspaceId, integrationConnections.id],
      name: "search_console_properties_connection_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "search_console_properties_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const searchConsoleObservations = pgTable(
  "search_console_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    integrationConnectionId: uuid("integration_connection_id").notNull(),
    searchConsolePropertyId: uuid("search_console_property_id").notNull(),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    windowStartDate: date("window_start_date").notNull(),
    windowEndDate: date("window_end_date").notNull(),
    propertyUrl: text("property_url").notNull(),
    query: text("query"),
    page: text("page"),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    ctrBasisPoints: integer("ctr_basis_points").notNull().default(0),
    averagePositionBasisPoints: integer("average_position_basis_points")
      .notNull()
      .default(0),
    sourceProvider: text("source_provider")
      .notNull()
      .default("google_search_console"),
    sourceTimezone: text("source_timezone").notNull().default("UTC"),
    completeness: text("completeness").notNull().default("COMPLETE"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("search_console_observations_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("search_console_observations_workspace_property_idx").on(
      table.workspaceId,
      table.searchConsolePropertyId,
      table.windowEndDate,
    ),
    foreignKey({
      columns: [table.workspaceId, table.integrationConnectionId],
      foreignColumns: [integrationConnections.workspaceId, integrationConnections.id],
      name: "search_console_observations_connection_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.searchConsolePropertyId],
      foreignColumns: [searchConsoleProperties.workspaceId, searchConsoleProperties.id],
      name: "search_console_observations_property_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "search_console_observations_website_workspace_fk",
    }).onDelete("cascade"),
    check("search_console_observations_clicks_check", sql`${table.clicks} >= 0`),
    check(
      "search_console_observations_impressions_check",
      sql`${table.impressions} >= 0`,
    ),
    check(
      "search_console_observations_ctr_check",
      sql`${table.ctrBasisPoints} BETWEEN 0 AND 10000`,
    ),
    check(
      "search_console_observations_position_check",
      sql`${table.averagePositionBasisPoints} >= 0`,
    ),
  ],
);

export const monitoringSchedules = pgTable(
  "monitoring_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    monitorKey: text("monitor_key").notNull(),
    monitorVersion: text("monitor_version").notNull(),
    cadence: text("cadence").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    configuration: jsonb("configuration")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    lastErrorSummary: text("last_error_summary"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("monitoring_schedules_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monitoring_schedules_active_target_unique").on(
      table.workspaceId,
      table.websiteId,
      table.monitorKey,
      table.monitorVersion,
    ),
    index("monitoring_schedules_due_idx").on(
      table.enabled,
      table.nextRunAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monitoring_schedules_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const monitoringRuns = pgTable(
  "monitoring_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monitoringScheduleId: uuid("monitoring_schedule_id"),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    auditId: uuid("audit_id"),
    auditRunId: uuid("audit_run_id"),
    monitorKey: text("monitor_key").notNull(),
    monitorVersion: text("monitor_version").notNull(),
    triggerType: monitoringTriggerTypeEnum("trigger_type").notNull(),
    status: monitoringRunStatusEnum("status").notNull().default("QUEUED"),
    sourceProvider: text("source_provider").notNull().default("optiq"),
    observationsProduced: integer("observations_produced").notNull().default(0),
    errorCode: text("error_code"),
    errorSummary: text("error_summary"),
    retryCount: integer("retry_count").notNull().default(0),
    idempotencyKey: text("idempotency_key").notNull(),
    workflowRunId: text("workflow_run_id"),
    ...workflowDispatchColumns(),
    costCents: integer("cost_cents").notNull().default(0),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("monitoring_runs_dispatch_due").on(table.dispatchNextAttemptAt, table.createdAt).where(sql`${table.status}='QUEUED' and ${table.startedAt} is null and ${table.completedAt} is null`),
    uniqueIndex("monitoring_runs_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monitoring_runs_idempotency_unique").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    index("monitoring_runs_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.monitoringScheduleId],
      foreignColumns: [monitoringSchedules.workspaceId, monitoringSchedules.id],
      name: "monitoring_runs_schedule_workspace_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monitoring_runs_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.auditRunId, table.auditId],
      foreignColumns: [
        auditRuns.workspaceId,
        auditRuns.id,
        auditRuns.auditId,
      ],
      name: "monitoring_runs_audit_run_workspace_fk",
    }).onDelete("set null"),
  ],
);

export const monitoringObservations = pgTable(
  "monitoring_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monitoringRunId: uuid("monitoring_run_id").notNull(),
    monitoringScheduleId: uuid("monitoring_schedule_id"),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    observationKey: text("observation_key").notNull(),
    observationType: text("observation_type").notNull(),
    sourceProvider: text("source_provider").notNull().default("optiq"),
    sourceUrl: text("source_url"),
    status: monitoringObservationStatusEnum("status").notNull(),
    severity: riskLevelEnum("severity").notNull().default("LOW"),
    evidenceConfidence: evidenceConfidenceEnum("evidence_confidence")
      .notNull()
      .default("LOW"),
    contentHash: text("content_hash"),
    summary: text("summary").notNull(),
    evidence: jsonb("evidence")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    limitations: jsonb("limitations")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("monitoring_observations_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("monitoring_observations_workspace_run_idx").on(
      table.workspaceId,
      table.monitoringRunId,
    ),
    index("monitoring_observations_workspace_site_idx").on(
      table.workspaceId,
      table.websiteId,
      table.observedAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.monitoringRunId],
      foreignColumns: [monitoringRuns.workspaceId, monitoringRuns.id],
      name: "monitoring_observations_run_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.monitoringScheduleId],
      foreignColumns: [monitoringSchedules.workspaceId, monitoringSchedules.id],
      name: "monitoring_observations_schedule_workspace_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monitoring_observations_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const competitorTargets = pgTable(
  "competitor_targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    name: text("name").notNull(),
    domain: text("domain").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    relationship: text("relationship").notNull().default("DIRECT_COMPETITOR"),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("competitor_targets_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("competitor_targets_workspace_website_domain_unique").on(
      table.workspaceId,
      table.websiteId,
      table.domain,
    ),
    index("competitor_targets_workspace_site_idx").on(
      table.workspaceId,
      table.websiteId,
      table.active,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "competitor_targets_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const competitorObservations = pgTable(
  "competitor_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    competitorTargetId: uuid("competitor_target_id").notNull(),
    monitoringRunId: uuid("monitoring_run_id"),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    httpStatus: integer("http_status"),
    observedTitle: text("observed_title"),
    observedMetaDescription: text("observed_meta_description"),
    contentHash: text("content_hash").notNull(),
    changedSincePrevious: boolean("changed_since_previous")
      .notNull()
      .default(false),
    changeSummary: text("change_summary").notNull(),
    evidence: jsonb("evidence")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    limitations: jsonb("limitations")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("competitor_observations_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    index("competitor_observations_workspace_target_idx").on(
      table.workspaceId,
      table.competitorTargetId,
      table.observedAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.competitorTargetId],
      foreignColumns: [competitorTargets.workspaceId, competitorTargets.id],
      name: "competitor_observations_target_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.monitoringRunId],
      foreignColumns: [monitoringRuns.workspaceId, monitoringRuns.id],
      name: "competitor_observations_run_workspace_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "competitor_observations_website_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const monthlyCycles = pgTable(
  "monthly_cycles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id"),
    servicePlan: servicePlanEnum("service_plan").notNull(),
    servicePlanVersion: text("service_plan_version")
      .notNull()
      .default(SERVICE_PLAN_DEFINITION_VERSION),
    cycleYear: integer("cycle_year").notNull(),
    cycleMonth: integer("cycle_month").notNull(),
    periodStartDate: date("period_start_date").notNull(),
    periodEndDate: date("period_end_date").notNull(),
    timezone: text("timezone").notNull().default("America/Denver"),
    status: monthlyCycleStatusEnum("status").notNull().default("OPEN"),
    creationSource: monthlyCycleCreationSourceEnum("creation_source")
      .notNull()
      .default("MANUAL"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    entitlementSnapshot: jsonb("entitlement_snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    internalSummary: text("internal_summary"),
    notes: text("notes"),
    agentWorkUnits: integer("agent_work_units").notNull().default(0),
    manualImplementationMinutes: integer("manual_implementation_minutes")
      .notNull()
      .default(0),
    majorContentAssetsCompleted: integer(
      "major_content_assets_completed",
    )
      .notNull()
      .default(0),
    existingPageOptimizationsCompleted: integer(
      "existing_page_optimizations_completed",
    )
      .notNull()
      .default(0),
    aiVisibilityObservationsUsed: integer(
      "ai_visibility_observations_used",
    )
      .notNull()
      .default(0),
    competitorTargetsActive: integer("competitor_targets_active")
      .notNull()
      .default(0),
    trackedKeywordsActive: integer("tracked_keywords_active")
      .notNull()
      .default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("monthly_cycles_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monthly_cycles_workspace_client_id_unique").on(
      table.workspaceId,
      table.clientId,
      table.id,
    ),
    uniqueIndex("monthly_cycles_client_period_unique").on(
      table.workspaceId,
      table.clientId,
      table.cycleYear,
      table.cycleMonth,
    ),
    index("monthly_cycles_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.dueAt,
    ),
    index("monthly_cycles_workspace_client_idx").on(
      table.workspaceId,
      table.clientId,
      table.status,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
      name: "monthly_cycles_client_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monthly_cycles_website_workspace_fk",
    }).onDelete("restrict"),
    check("monthly_cycles_year_check", sql`${table.cycleYear} BETWEEN 2000 AND 2200`),
    check("monthly_cycles_month_check", sql`${table.cycleMonth} BETWEEN 1 AND 12`),
    check(
      "monthly_cycles_period_check",
      sql`${table.periodStartDate} <= ${table.periodEndDate}`,
    ),
    check("monthly_cycles_agent_work_units_check", sql`${table.agentWorkUnits} >= 0`),
    check(
      "monthly_cycles_manual_minutes_check",
      sql`${table.manualImplementationMinutes} >= 0`,
    ),
    check(
      "monthly_cycles_major_content_check",
      sql`${table.majorContentAssetsCompleted} >= 0`,
    ),
    check(
      "monthly_cycles_page_opt_check",
      sql`${table.existingPageOptimizationsCompleted} >= 0`,
    ),
    check(
      "monthly_cycles_ai_visibility_check",
      sql`${table.aiVisibilityObservationsUsed} >= 0`,
    ),
    check(
      "monthly_cycles_competitors_check",
      sql`${table.competitorTargetsActive} >= 0`,
    ),
    check(
      "monthly_cycles_keywords_check",
      sql`${table.trackedKeywordsActive} >= 0`,
    ),
  ],
);

export const monthlyCycleDeliverables = pgTable(
  "monthly_cycle_deliverables",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monthlyCycleId: uuid("monthly_cycle_id").notNull(),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id"),
    deliverableKey: text("deliverable_key").notNull(),
    deliverableType: monthlyDeliverableTypeEnum("deliverable_type").notNull(),
    title: text("title").notNull(),
    status: monthlyDeliverableStatusEnum("status")
      .notNull()
      .default("NOT_STARTED"),
    entitlementSourceRule: text("entitlement_source_rule").notNull(),
    servicePlanVersion: text("service_plan_version").notNull(),
    targetCount: integer("target_count").notNull().default(1),
    completedCount: integer("completed_count").notNull().default(0),
    consumesEntitlement: boolean("consumes_entitlement")
      .notNull()
      .default(false),
    entitlementType: text("entitlement_type"),
    entitlementUnits: integer("entitlement_units").notNull().default(0),
    supportingRefs: jsonb("supporting_refs")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    completionEvidence: jsonb("completion_evidence")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    limitations: jsonb("limitations")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedByUserId: text("completed_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    waivedAt: timestamp("waived_at", { withTimezone: true }),
    waivedByUserId: text("waived_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    waiverReason: text("waiver_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("monthly_cycle_deliverables_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monthly_cycle_deliverables_workspace_cycle_id_unique").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.id,
    ),
    uniqueIndex("monthly_cycle_deliverables_cycle_key_unique").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.deliverableKey,
    ),
    index("monthly_cycle_deliverables_workspace_status_idx").on(
      table.workspaceId,
      table.status,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.monthlyCycleId],
      foreignColumns: [
        monthlyCycles.workspaceId,
        monthlyCycles.clientId,
        monthlyCycles.id,
      ],
      name: "monthly_cycle_deliverables_cycle_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monthly_cycle_deliverables_website_workspace_fk",
    }).onDelete("restrict"),
    check(
      "monthly_cycle_deliverables_target_count_check",
      sql`${table.targetCount} >= 0`,
    ),
    check(
      "monthly_cycle_deliverables_completed_count_check",
      sql`${table.completedCount} >= 0`,
    ),
    check(
      "monthly_cycle_deliverables_entitlement_units_check",
      sql`${table.entitlementUnits} >= 0`,
    ),
  ],
);

export const monthlyCycleWorkItems = pgTable(
  "monthly_cycle_work_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monthlyCycleId: uuid("monthly_cycle_id").notNull(),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    opportunityId: uuid("opportunity_id").notNull(),
    deliverableId: uuid("deliverable_id"),
    selectedReason: text("selected_reason").notNull(),
    contractualDeliverableReason: text("contractual_deliverable_reason"),
    scopeFit: opportunityPlanScopeEnum("scope_fit").notNull(),
    consumesEntitlement: boolean("consumes_entitlement")
      .notNull()
      .default(false),
    entitlementType: text("entitlement_type"),
    entitlementUnits: integer("entitlement_units").notNull().default(0),
    estimatedEffort: integer("estimated_effort").notNull(),
    status: monthlyWorkItemStatusEnum("status").notNull().default("SELECTED"),
    draftState: text("draft_state").notNull().default("NOT_REQUESTED"),
    approvalState: text("approval_state").notNull().default("NOT_REQUESTED"),
    completionState: monthlyWorkCompletionStateEnum("completion_state")
      .notNull()
      .default("NOT_STARTED"),
    manualImplementationMinutes: integer("manual_implementation_minutes")
      .notNull()
      .default(0),
    selectedByUserId: text("selected_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    selectedAt: timestamp("selected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    manualOverrideReason: text("manual_override_reason"),
    removedByUserId: text("removed_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removalReason: text("removal_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("monthly_cycle_work_items_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monthly_cycle_work_items_cycle_opportunity_unique").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.opportunityId,
    ),
    index("monthly_cycle_work_items_workspace_cycle_idx").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.status,
    ),
    index("monthly_cycle_work_items_workspace_opportunity_idx").on(
      table.workspaceId,
      table.opportunityId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.monthlyCycleId],
      foreignColumns: [
        monthlyCycles.workspaceId,
        monthlyCycles.clientId,
        monthlyCycles.id,
      ],
      name: "monthly_cycle_work_items_cycle_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.monthlyCycleId, table.deliverableId],
      foreignColumns: [
        monthlyCycleDeliverables.workspaceId,
        monthlyCycleDeliverables.monthlyCycleId,
        monthlyCycleDeliverables.id,
      ],
      name: "monthly_cycle_work_items_deliverable_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "monthly_cycle_work_items_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "monthly_cycle_work_items_opportunity_workspace_fk",
    }).onDelete("cascade"),
    check(
      "monthly_cycle_work_items_entitlement_units_check",
      sql`${table.entitlementUnits} >= 0`,
    ),
    check(
      "monthly_cycle_work_items_effort_check",
      sql`${table.estimatedEffort} BETWEEN 1 AND 5`,
    ),
    check(
      "monthly_cycle_work_items_manual_minutes_check",
      sql`${table.manualImplementationMinutes} >= 0`,
    ),
  ],
);

export const implementationPackages = pgTable("implementation_packages", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(),
  websiteId: uuid("website_id").notNull(),
  opportunityId: uuid("opportunity_id").notNull(),
  artifactId: uuid("artifact_id").notNull(),
  artifactVersion: integer("artifact_version").notNull(),
  approvalId: uuid("approval_id").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  contentHash: text("content_hash").notNull(),
  createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, table => [
  uniqueIndex("implementation_packages_workspace_id_unique").on(table.workspaceId, table.id),
  uniqueIndex("implementation_packages_artifact_unique").on(table.workspaceId, table.artifactId, table.artifactVersion),
  uniqueIndex("implementation_packages_binding_unique").on(table.workspaceId, table.id, table.artifactId, table.artifactVersion),
  foreignKey({ columns: [table.workspaceId, table.clientId, table.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "implementation_packages_site_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.clientId, table.opportunityId], foreignColumns: [opportunities.workspaceId, opportunities.clientId, opportunities.id], name: "implementation_packages_opportunity_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.artifactId, table.artifactVersion], foreignColumns: [draftArtifacts.workspaceId, draftArtifacts.id, draftArtifacts.artifactVersion], name: "implementation_packages_artifact_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.workspaceId, table.approvalId], foreignColumns: [approvalRequests.workspaceId, approvalRequests.id], name: "implementation_packages_approval_fk" }).onDelete("restrict"),
]).enableRLS();

export const manualImplementationRecords = pgTable(
  "manual_implementation_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monthlyCycleId: uuid("monthly_cycle_id").notNull(),
    cycleWorkItemId: uuid("cycle_work_item_id").notNull(),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    opportunityId: uuid("opportunity_id").notNull(),
    artifactId: uuid("artifact_id"),
    artifactVersion: integer("artifact_version"),
    implementationPackageId: uuid("implementation_package_id"),
    whatImplemented: text("what_implemented").notNull(),
    implementationDate: date("implementation_date").notNull(),
    manualMinutes: integer("manual_minutes").notNull(),
    implementationNotes: text("implementation_notes"),
    evidenceReference: text("evidence_reference"),
    qualifiesForPlan: boolean("qualifies_for_plan").notNull().default(true),
    entitlementType: text("entitlement_type")
      .notNull()
      .default("manual_implementation_minutes"),
    implementedByUserId: text("implemented_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("manual_implementation_records_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    foreignKey({ columns: [table.workspaceId, table.implementationPackageId, table.artifactId, table.artifactVersion], foreignColumns: [implementationPackages.workspaceId, implementationPackages.id, implementationPackages.artifactId, implementationPackages.artifactVersion], name: "manual_implementation_package_binding_fk" }).onDelete("restrict"),
    check("manual_implementation_package_binding_check", sql`${table.implementationPackageId} is null or (${table.artifactId} is not null and ${table.artifactVersion} is not null)`),
    index("manual_implementation_records_workspace_cycle_idx").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.monthlyCycleId],
      foreignColumns: [
        monthlyCycles.workspaceId,
        monthlyCycles.clientId,
        monthlyCycles.id,
      ],
      name: "manual_implementation_records_cycle_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.cycleWorkItemId],
      foreignColumns: [monthlyCycleWorkItems.workspaceId, monthlyCycleWorkItems.id],
      name: "manual_implementation_records_work_item_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "manual_implementation_records_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "manual_implementation_records_opportunity_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.artifactId, table.artifactVersion],
      foreignColumns: [
        draftArtifacts.workspaceId,
        draftArtifacts.id,
        draftArtifacts.artifactVersion,
      ],
      name: "manual_implementation_records_artifact_workspace_fk",
    }).onDelete("restrict"),
    check(
      "manual_implementation_records_minutes_check",
      sql`${table.manualMinutes} >= 0`,
    ),
  ],
);

export const implementationVerificationRecords = pgTable(
  "implementation_verification_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monthlyCycleId: uuid("monthly_cycle_id").notNull(),
    cycleWorkItemId: uuid("cycle_work_item_id").notNull(),
    implementationRecordId: uuid("implementation_record_id"),
    agentRunId: uuid("agent_run_id"),
    implementationPackageId: uuid("implementation_package_id"),
    methodKind: text("method_kind").notNull().default("HUMAN"),
    clientId: uuid("client_id").notNull(),
    websiteId: uuid("website_id").notNull(),
    opportunityId: uuid("opportunity_id").notNull(),
    status: implementationVerificationStatusEnum("status").notNull(),
    verificationMethod: text("verification_method").notNull(),
    evidence: jsonb("evidence")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    limitations: jsonb("limitations")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    verifiedByUserId: text("verified_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    verifiedAt: timestamp("verified_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("implementation_verification_records_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("implementation_verification_run_unique").on(table.workspaceId, table.agentRunId),
    foreignKey({ columns: [table.workspaceId, table.agentRunId], foreignColumns: [agentRuns.workspaceId, agentRuns.id], name: "implementation_verification_run_fk" }).onDelete("restrict"),
    foreignKey({ columns: [table.workspaceId, table.implementationPackageId], foreignColumns: [implementationPackages.workspaceId, implementationPackages.id], name: "implementation_verification_package_fk" }).onDelete("restrict"),
    check("implementation_verification_method_check", sql`${table.methodKind} in ('HUMAN', 'DETERMINISTIC')`),
    index("implementation_verification_records_workspace_cycle_idx").on(
      table.workspaceId,
      table.monthlyCycleId,
      table.verifiedAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.monthlyCycleId],
      foreignColumns: [
        monthlyCycles.workspaceId,
        monthlyCycles.clientId,
        monthlyCycles.id,
      ],
      name: "implementation_verification_records_cycle_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.cycleWorkItemId],
      foreignColumns: [monthlyCycleWorkItems.workspaceId, monthlyCycleWorkItems.id],
      name: "implementation_verification_records_work_item_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.implementationRecordId],
      foreignColumns: [
        manualImplementationRecords.workspaceId,
        manualImplementationRecords.id,
      ],
      name: "implementation_verification_records_implementation_workspace_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.websiteId],
      foreignColumns: [websites.workspaceId, websites.clientId, websites.id],
      name: "implementation_verification_records_website_workspace_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.opportunityId],
      foreignColumns: [
        opportunities.workspaceId,
        opportunities.clientId,
        opportunities.id,
      ],
      name: "implementation_verification_records_opportunity_workspace_fk",
    }).onDelete("cascade"),
  ],
);

export const monthlyReports = pgTable(
  "monthly_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    monthlyCycleId: uuid("monthly_cycle_id").notNull(),
    clientId: uuid("client_id").notNull(),
    status: monthlyReportStatusEnum("status").notNull().default("DRAFT"),
    title: text("title").notNull(),
    executiveSummary: text("executive_summary").notNull(),
    methodologyVersion: text("methodology_version")
      .notNull()
      .default("monthly-report-deterministic-v1.0"),
    reportPeriodStartDate: date("report_period_start_date").notNull(),
    reportPeriodEndDate: date("report_period_end_date").notNull(),
    timezone: text("timezone").notNull(),
    servicePlan: servicePlanEnum("service_plan").notNull(),
    servicePlanVersion: text("service_plan_version").notNull(),
    planSnapshot: jsonb("plan_snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    sourceWindows: jsonb("source_windows")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sections: jsonb("sections")
      .$type<Record<string, unknown>>()
      .notNull(),
    dataLimitations: jsonb("data_limitations")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
    immutableSnapshot: jsonb("immutable_snapshot")
      .$type<Record<string, unknown>>(),
    snapshotHash: text("snapshot_hash"),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedByUserId: text("finalized_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("monthly_reports_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
    uniqueIndex("monthly_reports_cycle_unique").on(
      table.workspaceId,
      table.monthlyCycleId,
    ),
    index("monthly_reports_workspace_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.workspaceId, table.clientId, table.monthlyCycleId],
      foreignColumns: [
        monthlyCycles.workspaceId,
        monthlyCycles.clientId,
        monthlyCycles.id,
      ],
      name: "monthly_reports_cycle_workspace_fk",
    }).onDelete("cascade"),
    check(
      "monthly_reports_period_check",
      sql`${table.reportPeriodStartDate} <= ${table.reportPeriodEndDate}`,
    ),
  ],
);

export const workspaceFeatureFlags = pgTable(
  "workspace_feature_flags",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    environment: text("environment").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.key, table.environment],
      name: "workspace_feature_flags_pk",
    }),
  ],
);

export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorType: actorTypeEnum("actor_type").notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    actorAgentRunId: uuid("actor_agent_run_id"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    summary: jsonb("summary")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    correlationId: text("correlation_id"),
    createdAt: createdAt(),
  },
  (table) => [
    index("activity_events_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    index("activity_events_correlation_idx").on(table.correlationId),
  ],
);

// QA-only execution domain. Public fixture reads expose metadata only; all
// approvals and mutations remain authenticated, tenant scoped and governed.
export const qaExecutionFixtures = pgTable("qa_execution_fixtures", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(),
  title: text("title").notNull().default("Home"), description: text("description").notNull().default(""),
  revision: integer("revision").notNull().default(1),
  faultMode: text("fault_mode").$type<"NONE" | "TITLE_MISMATCH">().notNull().default("NONE"),
  lastOperation: text("last_operation").$type<"INITIAL" | "APPLY" | "ROLLBACK">().notNull().default("INITIAL"),
  lastChangeId: text("last_change_id"), createdByUserId: text("created_by_user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("qa_execution_fixtures_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("qa_execution_fixtures_binding_unique").on(t.workspaceId, t.clientId, t.websiteId, t.id),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "qa_execution_fixture_site_fk" }).onDelete("restrict"),
  check("qa_fixture_metadata_bounds", sql`length(${t.title}) between 1 and 160 and length(${t.description}) <= 320 and ${t.revision} > 0`),
  check("qa_fixture_mode_check", sql`${t.faultMode} in ('NONE','TITLE_MISMATCH') and ${t.lastOperation} in ('INITIAL','APPLY','ROLLBACK')`),
]).enableRLS();

export const executionApprovals = pgTable("execution_approvals", {
  id: uuid("id").primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(), opportunityId: uuid("opportunity_id").notNull(),
  fixtureId: uuid("fixture_id").notNull(), implementationPackageId: uuid("implementation_package_id").notNull(),
  artifactId: uuid("artifact_id").notNull(), artifactVersion: integer("artifact_version").notNull(),
  actionSummary: jsonb("action_summary").$type<Record<string, unknown>>().notNull(), actionHash: text("action_hash").notNull(),
  status: text("status").$type<"PENDING" | "APPROVED" | "REJECTED">().notNull().default("PENDING"),
  requestedByUserId: text("requested_by_user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
  decidedByUserId: text("decided_by_user_id").references(() => user.id, { onDelete: "restrict" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }), createdAt: createdAt(),
}, t => [
  uniqueIndex("execution_approvals_workspace_id_unique").on(t.workspaceId, t.id),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId, t.fixtureId], foreignColumns: [qaExecutionFixtures.workspaceId, qaExecutionFixtures.clientId, qaExecutionFixtures.websiteId, qaExecutionFixtures.id], name: "execution_approval_fixture_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.implementationPackageId, t.artifactId, t.artifactVersion], foreignColumns: [implementationPackages.workspaceId, implementationPackages.id, implementationPackages.artifactId, implementationPackages.artifactVersion], name: "execution_approval_package_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.opportunityId], foreignColumns: [opportunities.workspaceId, opportunities.clientId, opportunities.id], name: "execution_approval_opportunity_fk" }).onDelete("restrict"),
  check("execution_approval_status_check", sql`${t.status} in ('PENDING','APPROVED','REJECTED')`),
]).enableRLS();

export const executionRecords = pgTable("execution_records", {
  id: uuid("id").primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(), opportunityId: uuid("opportunity_id").notNull(),
  fixtureId: uuid("fixture_id").notNull(), implementationPackageId: uuid("implementation_package_id").notNull(),
  approvalId: uuid("approval_id").notNull(), agentRunId: uuid("agent_run_id").notNull(),
  actionKey: text("action_key").notNull(), actionVersion: text("action_version").notNull(), target: text("target").notNull(),
  kind: text("kind").$type<"APPLY" | "ROLLBACK">().notNull(), parentExecutionId: uuid("parent_execution_id"),
  actionSummary: jsonb("action_summary").$type<Record<string, unknown>>().notNull(), actionHash: text("action_hash").notNull(),
  preChangeSnapshot: jsonb("pre_change_snapshot").$type<Record<string, unknown>>().notNull(),
  postChangeSnapshot: jsonb("post_change_snapshot").$type<Record<string, unknown>>(),
  status: text("status").$type<ExecutionStatus>().notNull().default("QUEUED"),
  idempotencyKey: text("idempotency_key").notNull(), changeId: text("change_id"),
  verificationRunId: uuid("verification_run_id"), verificationStatus: text("verification_status"),
  verificationSnapshot: jsonb("verification_snapshot").$type<Record<string, unknown>>(),
  errorSummary: text("error_summary"), actorUserId: text("actor_user_id").notNull().references(() => user.id, { onDelete: "restrict" }),
  trigger: text("trigger").$type<"USER" | "AUTOMATIC_ROLLBACK">().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }), completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("execution_records_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("execution_records_idempotency_unique").on(t.workspaceId, t.idempotencyKey),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId, t.fixtureId], foreignColumns: [qaExecutionFixtures.workspaceId, qaExecutionFixtures.clientId, qaExecutionFixtures.websiteId, qaExecutionFixtures.id], name: "execution_record_fixture_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.implementationPackageId], foreignColumns: [implementationPackages.workspaceId, implementationPackages.id], name: "execution_record_package_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.approvalId], foreignColumns: [executionApprovals.workspaceId, executionApprovals.id], name: "execution_record_approval_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.agentRunId], foreignColumns: [agentRuns.workspaceId, agentRuns.id], name: "execution_record_run_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.verificationRunId], foreignColumns: [agentRuns.workspaceId, agentRuns.id], name: "execution_record_verifier_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.parentExecutionId], foreignColumns: [t.workspaceId, t.id], name: "execution_record_parent_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.opportunityId], foreignColumns: [opportunities.workspaceId, opportunities.clientId, opportunities.id], name: "execution_record_opportunity_fk" }).onDelete("restrict"),
  check("execution_record_status_check", sql`${t.status} in ('QUEUED','RUNNING','SUCCEEDED','FAILED','ROLLED_BACK','ROLLBACK_FAILED','BLOCKED','VERIFYING','VERIFIED')`),
  check("execution_record_kind_check", sql`(${t.kind} = 'APPLY' and ${t.parentExecutionId} is null) or (${t.kind} = 'ROLLBACK' and ${t.parentExecutionId} is not null)`),
]).enableRLS();

// Observed AI Visibility is a separate measurement history, never an audit score input.
export const aiVisibilityPromptSets = pgTable("ai_visibility_prompt_sets", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(),
  key: text("key").notNull(), version: integer("version").notNull(), name: text("name").notNull(),
  status: text("status").notNull().default("ACTIVE"), templateVersion: text("template_version").notNull(),
  generatedFromFactRefs: jsonb("generated_from_fact_refs").$type<string[]>().notNull(),
  aliases: jsonb("aliases").$type<AliasSnapshot>().notNull(), contentHash: text("content_hash").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => user.id, { onDelete: "restrict" }), createdAt: createdAt(),
}, t => [
  uniqueIndex("ai_vis_sets_binding").on(t.workspaceId, t.clientId, t.websiteId, t.id),
  uniqueIndex("ai_vis_sets_version").on(t.workspaceId, t.websiteId, t.key, t.version),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "ai_vis_sets_site_fk" }).onDelete("restrict"),
  check("ai_vis_sets_version_positive", sql`${t.version}>0 and ${t.status} in ('ACTIVE','RETIRED')`),
]).enableRLS();

export const aiVisibilityPrompts = pgTable("ai_visibility_prompts", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(), promptSetId: uuid("prompt_set_id").notNull(),
  key: text("key").notNull(), templateKey: text("template_key").notNull(), renderedPrompt: text("rendered_prompt").notNull(), promptHash: text("prompt_hash").notNull(),
  serviceFactId: uuid("service_fact_id").notNull(), locationFactId: uuid("location_fact_id").notNull(), optionalFactRefs: jsonb("optional_fact_refs").$type<string[]>().notNull().default([]),
  active: boolean("active").notNull().default(true), createdAt: createdAt(),
}, t => [
  uniqueIndex("ai_vis_prompts_binding").on(t.workspaceId, t.promptSetId, t.id),
  uniqueIndex("ai_vis_prompts_key").on(t.workspaceId, t.promptSetId, t.key),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId, t.promptSetId], foreignColumns: [aiVisibilityPromptSets.workspaceId, aiVisibilityPromptSets.clientId, aiVisibilityPromptSets.websiteId, aiVisibilityPromptSets.id], name: "ai_vis_prompts_set_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.serviceFactId], foreignColumns: [businessFacts.workspaceId, businessFacts.id], name: "ai_vis_prompts_service_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.locationFactId], foreignColumns: [businessFacts.workspaceId, businessFacts.id], name: "ai_vis_prompts_location_fk" }).onDelete("restrict"),
  check("ai_vis_prompt_bounds", sql`length(${t.renderedPrompt}) between 1 and 1500`),
]).enableRLS();

export const aiVisibilityRuns = pgTable("ai_visibility_runs", {
  workflowRunId: text("workflow_run_id"),
  ...workflowDispatchColumns(),
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(), promptSetId: uuid("prompt_set_id").notNull(), promptSetVersion: integer("prompt_set_version").notNull(),
  source: text("source").$type<ObservationSource>().notNull(), surface: text("surface").notNull(), adapterVersion: text("adapter_version").notNull(), model: text("model").notNull(),
  trigger: text("trigger").notNull(), status: text("status").$type<"QUEUED" | "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED" | "UNAVAILABLE">().notNull().default("QUEUED"),
  window: text("window").notNull(), idempotencyKey: text("idempotency_key").notNull(),
  context: jsonb("context").$type<Record<string, unknown>>().notNull(), budget: jsonb("budget").$type<Record<string, number>>().notNull(),
  promptCount: integer("prompt_count").notNull(), successCount: integer("success_count").notNull().default(0), errorCount: integer("error_count").notNull().default(0), unavailableCount: integer("unavailable_count").notNull().default(0),
  usage: jsonb("usage").$type<Record<string, unknown>>().notNull().default({}), limitations: jsonb("limitations").$type<string[]>().notNull().default([]),
  actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "restrict" }),
  startedAt: timestamp("started_at", { withTimezone: true }), completedAt: timestamp("completed_at", { withTimezone: true }), createdAt: createdAt(),
}, t => [
  index("ai_visibility_runs_dispatch_due").on(t.dispatchNextAttemptAt, t.createdAt).where(sql`${t.status}='QUEUED' and ${t.startedAt} is null and ${t.completedAt} is null`),
  uniqueIndex("ai_vis_runs_workspace_id").on(t.workspaceId, t.id),
  uniqueIndex("ai_vis_runs_binding").on(t.workspaceId, t.promptSetId, t.id),
  uniqueIndex("ai_vis_runs_idempotency").on(t.workspaceId, t.idempotencyKey),
  // A changed prompt-set version cannot bypass a paid cadence window.
  uniqueIndex("ai_vis_runs_paid_window").on(t.workspaceId, t.websiteId, t.surface, t.window).where(sql`${t.source}='API'`),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId, t.promptSetId], foreignColumns: [aiVisibilityPromptSets.workspaceId, aiVisibilityPromptSets.clientId, aiVisibilityPromptSets.websiteId, aiVisibilityPromptSets.id], name: "ai_vis_runs_set_fk" }).onDelete("restrict"),
  check("ai_vis_run_bounds", sql`${t.promptCount} between 1 and 30 and ${t.successCount}>=0 and ${t.errorCount}>=0 and ${t.unavailableCount}>=0 and ${t.source} in ('API','MANUAL','QA_FIXTURE') and ${t.status} in ('QUEUED','RUNNING','SUCCEEDED','PARTIAL','FAILED','UNAVAILABLE')`),
]).enableRLS();

export const aiVisibilityCalls = pgTable("ai_visibility_calls", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  promptSetId: uuid("prompt_set_id").notNull(), runId: uuid("run_id").notNull(), promptId: uuid("prompt_id").notNull(),
  createdAt: createdAt(),
}, t => [
  uniqueIndex("ai_vis_calls_binding").on(t.workspaceId, t.promptSetId, t.runId, t.promptId, t.id),
  uniqueIndex("ai_vis_calls_once").on(t.workspaceId, t.runId, t.promptId),
  foreignKey({ columns: [t.workspaceId, t.promptSetId, t.runId], foreignColumns: [aiVisibilityRuns.workspaceId, aiVisibilityRuns.promptSetId, aiVisibilityRuns.id], name: "ai_vis_calls_run_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.promptSetId, t.promptId], foreignColumns: [aiVisibilityPrompts.workspaceId, aiVisibilityPrompts.promptSetId, aiVisibilityPrompts.id], name: "ai_vis_calls_prompt_fk" }).onDelete("restrict"),
]).enableRLS();

export const aiVisibilityObservations = pgTable("ai_visibility_observations", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  promptSetId: uuid("prompt_set_id").notNull(), runId: uuid("run_id").notNull(), promptId: uuid("prompt_id").notNull(), callId: uuid("call_id").notNull(),
  source: text("source").$type<ObservationSource>().notNull(), surface: text("surface").notNull(), model: text("model").notNull(),
  status: text("status").$type<"SUCCEEDED" | "FAILED" | "UNAVAILABLE">().notNull(),
  renderedPrompt: text("rendered_prompt").notNull(), promptHash: text("prompt_hash").notNull(), answerHash: text("answer_hash"), providerResponseId: text("provider_response_id"),
  parsed: jsonb("parsed").$type<ParsedObservation>(), parserVersion: text("parser_version").notNull(),
  usage: jsonb("usage").$type<Record<string, unknown>>().notNull(), limitations: jsonb("limitations").$type<string[]>().notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(), recordedByUserId: text("recorded_by_user_id").references(() => user.id, { onDelete: "restrict" }), createdAt: createdAt(),
}, t => [
  uniqueIndex("ai_vis_observations_binding").on(t.workspaceId, t.id),
  uniqueIndex("ai_vis_observations_once").on(t.workspaceId, t.runId, t.promptId),
  foreignKey({ columns: [t.workspaceId, t.promptSetId, t.runId, t.promptId, t.callId], foreignColumns: [aiVisibilityCalls.workspaceId, aiVisibilityCalls.promptSetId, aiVisibilityCalls.runId, aiVisibilityCalls.promptId, aiVisibilityCalls.id], name: "ai_vis_observation_call_fk" }).onDelete("restrict"),
  check("ai_vis_observation_status", sql`${t.status} in ('SUCCEEDED','FAILED','UNAVAILABLE') and ((${t.status}='SUCCEEDED' and ${t.parsed} is not null and ${t.answerHash} is not null) or (${t.status}<>'SUCCEEDED' and ${t.parsed} is null))`),
]).enableRLS();

export const aiVisibilityCaptures = pgTable("ai_visibility_captures", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  observationId: uuid("observation_id").notNull(), answer: text("answer").notNull(), providerData: jsonb("provider_data").$type<Record<string, unknown>>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), createdAt: createdAt(),
}, t => [
  uniqueIndex("ai_vis_capture_observation").on(t.workspaceId, t.observationId),
  foreignKey({ columns: [t.workspaceId, t.observationId], foreignColumns: [aiVisibilityObservations.workspaceId, aiVisibilityObservations.id], name: "ai_vis_capture_observation_fk" }).onDelete("restrict"),
  check("ai_vis_capture_bounds", sql`length(${t.answer})<=100000 and ${t.expiresAt}>${t.createdAt}`),
]).enableRLS();

// Internal operating controls. These are not service-plan or subscription billing.
export const workspaceOperations = pgTable("workspace_operations", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id, { onDelete: "restrict" }),
  pausedAll: boolean("paused_all").notNull().default(false),
  pausedMonitoring: boolean("paused_monitoring").notNull().default(false),
  pausedAi: boolean("paused_ai").notNull().default(false),
  pausedExecution: boolean("paused_execution").notNull().default(false),
  monthlyCostUsd: numeric("monthly_cost_usd", { precision: 14, scale: 6 }).notNull().default("0"),
  activeWorkflowLimit: integer("active_workflow_limit").notNull().default(5),
  aiCallLimit: integer("ai_call_limit").notNull().default(100),
  visibilityCallLimit: integer("visibility_call_limit").notNull().default(100),
  crawlConcurrency: integer("crawl_concurrency").notNull().default(2),
  reason: text("reason"), actorUserId: text("actor_user_id").references(() => user.id),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  resumedAt: timestamp("resumed_at", { withTimezone: true }), resumedBy: text("resumed_by").references(() => user.id),
  updatedAt: updatedAt(),
}, t => [check("workspace_operations_bounds", sql`${t.monthlyCostUsd} between 0 and 10000 and ${t.activeWorkflowLimit} between 0 and 20 and ${t.aiCallLimit} between 0 and 10000 and ${t.visibilityCallLimit} between 0 and 10000 and ${t.crawlConcurrency} between 0 and 5`)]).enableRLS();

// Non-tenant platform singleton. Only server-authorized platform operators may write.
export const platformOperations = pgTable("platform_operations", {
  id: text("id").primaryKey().default("global"), pausedAll: boolean("paused_all").notNull().default(false),
  pausedMonitoring: boolean("paused_monitoring").notNull().default(false), pausedAi: boolean("paused_ai").notNull().default(false),
  pausedExecution: boolean("paused_execution").notNull().default(false),
  reason: text("reason"), actorUserId: text("actor_user_id").references(() => user.id),
  pausedAt: timestamp("paused_at", { withTimezone: true }), resumedAt: timestamp("resumed_at", { withTimezone: true }),
  resumedBy: text("resumed_by").references(() => user.id), updatedAt: updatedAt(),
}, t => [check("platform_operations_singleton", sql`${t.id}='global'`)]).enableRLS();

export const usageLedger = pgTable("usage_ledger", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  clientId: uuid("client_id"), websiteId: uuid("website_id"),
  agentRunId: uuid("agent_run_id"), monitoringRunId: uuid("monitoring_run_id"), visibilityRunId: uuid("visibility_run_id"), auditRunId: uuid("audit_run_id"),
  sourceKey: text("source_key").notNull(), provider: text("provider").notNull(), category: text("category").notNull(),
  units: integer("units").notNull().default(1), calls: integer("calls"), toolCalls: integer("tool_calls"),
  inputTokens: integer("input_tokens"), outputTokens: integer("output_tokens"),
  estimatedCostUsd: numeric("estimated_cost_usd", { precision: 14, scale: 6 }), actualCostUsd: numeric("actual_cost_usd", { precision: 14, scale: 6 }),
  currency: text("currency").notNull().default("USD"),
  reservedCostUsd: numeric("reserved_cost_usd", { precision: 14, scale: 6 }).notNull().default("0"), reservedCalls: integer("reserved_calls").notNull().default(0),
  state: text("state").notNull().default("RESERVED"), outcome: text("outcome").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(), measurementWindow: text("measurement_window").notNull(),
  sourceVersion: text("source_version").notNull(), metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("usage_ledger_source_unique").on(t.workspaceId, t.sourceKey), index("usage_ledger_window").on(t.workspaceId, t.measurementWindow),
  foreignKey({ columns: [t.workspaceId, t.clientId], foreignColumns: [clients.workspaceId, clients.id], name: "usage_client_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "usage_site_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.agentRunId], foreignColumns: [agentRuns.workspaceId, agentRuns.id], name: "usage_agent_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.monitoringRunId], foreignColumns: [monitoringRuns.workspaceId, monitoringRuns.id], name: "usage_monitor_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.visibilityRunId], foreignColumns: [aiVisibilityRuns.workspaceId, aiVisibilityRuns.id], name: "usage_visibility_fk" }).onDelete("restrict"),
  foreignKey({ columns: [t.workspaceId, t.auditRunId], foreignColumns: [auditRuns.workspaceId, auditRuns.id], name: "usage_audit_fk" }).onDelete("restrict"),
  check("usage_source_exactly_one", sql`num_nonnulls(${t.agentRunId},${t.monitoringRunId},${t.visibilityRunId},${t.auditRunId})=1`),
  check("usage_bounds", sql`${t.units}>=0 and ${t.calls}>=0 and ${t.toolCalls}>=0 and ${t.inputTokens}>=0 and ${t.outputTokens}>=0 and ${t.estimatedCostUsd}>=0 and ${t.actualCostUsd}>=0 and ${t.reservedCostUsd}>=0 and ${t.reservedCalls}>=0 and ${t.currency}='USD' and ${t.state} in ('RESERVED','RECORDED')`),
]).enableRLS();

export const operationRateLimits = pgTable("operation_rate_limits", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  actorKey: text("actor_key").notNull(), action: text("action").notNull(), windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
}, t => [primaryKey({ columns: [t.workspaceId, t.actorKey, t.action, t.windowStart] }), check("operation_rate_count", sql`${t.count}>=0`)]).enableRLS();

export const retentionCleanupRuns = pgTable("retention_cleanup_runs", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  status: text("status").notNull(), dryRun: boolean("dry_run").notNull(), eligibleCount: integer("eligible_count").notNull(), deletedCount: integer("deleted_count").notNull(),
  batchSize: integer("batch_size").notNull(), actorUserId: text("actor_user_id").references(() => user.id),
  errorCode: text("error_code"), startedAt: timestamp("started_at", { withTimezone: true }).notNull(), completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
}, t => [check("retention_cleanup_bounds", sql`${t.batchSize} between 1 and 100 and ${t.deletedCount} between 0 and ${t.batchSize} and ${t.eligibleCount}>=0 and ${t.status} in ('SUCCEEDED','FAILED')`)]).enableRLS();

// Merchant services only. These records never grant SaaS entitlements or start agents.
export const serviceOrders = pgTable("service_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  paymentMode: text("payment_mode").$type<PaymentMode>().notNull().default("test"),
  merchantAccountId: text("merchant_account_id"), legalSeller: text("legal_seller"), activationApprovalReference: text("activation_approval_reference"),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(),
  service: text("service").notNull(), scopeReference: text("scope_reference").notNull(),
  scopeSha256: text("scope_sha256").notNull(), termsVersion: text("terms_version").notNull(),
  signedAt: timestamp("signed_at", { withTimezone: true }).notNull(),
  customerEmail: text("customer_email").notNull(), deliveryOperator: text("delivery_operator").notNull(),
  totalCents: integer("total_cents").notNull(), depositCents: integer("deposit_cents").notNull(),
  onboarding: jsonb("onboarding").$type<OnboardingEvidence>().notNull(),
  onboardingVersion: integer("onboarding_version").notNull().default(1),
  createdBy: text("created_by").notNull().references(() => user.id),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("service_orders_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("service_orders_mode_unique").on(t.workspaceId, t.id, t.paymentMode),
  uniqueIndex("service_orders_scope_unique").on(t.workspaceId, t.paymentMode, t.scopeReference),
  check("service_orders_mode", sql`${t.paymentMode} in ('test','live')`),
  check("service_orders_live_identity", sql`${t.paymentMode}<>'live' or (${t.merchantAccountId} is not null and ${t.legalSeller} is not null and ${t.activationApprovalReference} is not null)`),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "service_orders_website_client_fk" }),
  check("service_orders_amounts", sql`(${t.service}='AUDIT_ONLY' and ${t.totalCents}=49500 and ${t.depositCents}=49500) or (${t.service}='LAUNCH' and ${t.totalCents} between 150000 and 10000000 and ${t.depositCents}*2=${t.totalCents})`),
]).enableRLS();

export const servicePayments = pgTable("service_payments", {
  id: uuid("id").defaultRandom().primaryKey(), workspaceId: uuid("workspace_id").notNull(), orderId: uuid("order_id").notNull(),
  paymentMode: text("payment_mode").$type<PaymentMode>().notNull().default("test"),
  installment: text("installment").notNull(), amountCents: integer("amount_cents").notNull(),
  accountId: text("account_id").notNull(), baseUrl: text("base_url").notNull(),
  state: text("state").notNull().default("PENDING"),
  customerId: text("customer_id"), sessionId: text("session_id"), checkoutUrl: text("checkout_url"),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  reviewReason: text("review_reason"), createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("service_payments_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("service_payments_installment_unique").on(t.workspaceId, t.orderId, t.installment),
  uniqueIndex("service_payments_session_unique").on(t.accountId, t.paymentMode, t.sessionId),
  check("service_payments_mode", sql`${t.paymentMode} in ('test','live')`),
  foreignKey({ columns: [t.workspaceId, t.orderId, t.paymentMode], foreignColumns: [serviceOrders.workspaceId, serviceOrders.id, serviceOrders.paymentMode], name: "service_payments_order_fk" }),
  check("service_payments_bounds", sql`${t.amountCents} between 1 and 10000000 and ${t.installment} in ('INITIAL','BALANCE') and ${t.state} in ('PENDING','PAID','REVIEW')`),
]).enableRLS();

// Monthly plans charged by an automatic card subscription. Like service orders,
// these records never grant SaaS entitlements or start agents.
export const serviceSubscriptions = pgTable("service_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  paymentMode: text("payment_mode").$type<PaymentMode>().notNull(),
  merchantAccountId: text("merchant_account_id").notNull(), legalSeller: text("legal_seller"), activationApprovalReference: text("activation_approval_reference"),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  clientId: uuid("client_id").notNull(), websiteId: uuid("website_id").notNull(),
  plan: text("plan").notNull(), monthlyCents: integer("monthly_cents").notNull(),
  scopeReference: text("scope_reference").notNull(), scopeSha256: text("scope_sha256").notNull(),
  termsVersion: text("terms_version").notNull(),
  signedAt: timestamp("signed_at", { withTimezone: true }).notNull(),
  customerEmail: text("customer_email").notNull(), baseUrl: text("base_url").notNull(),
  state: text("state").notNull().default("PENDING"),
  // A payment setup page lasts under a day; a later attempt replaces an expired one.
  attempt: integer("attempt").notNull().default(1),
  customerId: text("customer_id"), sessionId: text("session_id"), checkoutUrl: text("checkout_url"),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  subscriptionId: text("subscription_id"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  lastPaidAt: timestamp("last_paid_at", { withTimezone: true }),
  reviewReason: text("review_reason"),
  createdBy: text("created_by").notNull().references(() => user.id),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, t => [
  uniqueIndex("service_subscriptions_workspace_id_unique").on(t.workspaceId, t.id),
  uniqueIndex("service_subscriptions_scope_unique").on(t.workspaceId, t.paymentMode, t.scopeReference),
  uniqueIndex("service_subscriptions_provider_unique").on(t.merchantAccountId, t.paymentMode, t.subscriptionId),
  check("service_subscriptions_mode", sql`${t.paymentMode} in ('test','live')`),
  check("service_subscriptions_live_identity", sql`${t.paymentMode}<>'live' or (${t.legalSeller} is not null and ${t.activationApprovalReference} is not null)`),
  foreignKey({ columns: [t.workspaceId, t.clientId, t.websiteId], foreignColumns: [websites.workspaceId, websites.clientId, websites.id], name: "service_subscriptions_website_client_fk" }),
  check("service_subscriptions_plan", sql`(${t.plan}='ESSENTIALS' and ${t.monthlyCents}=75000) or (${t.plan}='GROWTH' and ${t.monthlyCents}=125000) or (${t.plan}='PRO' and ${t.monthlyCents}=200000)`),
  check("service_subscriptions_bounds", sql`${t.attempt} between 1 and 50 and ${t.state} in ('PENDING','ACTIVE','PAST_DUE','CANCELED','REVIEW')`),
]).enableRLS();

export const servicePaymentEvents = pgTable("service_payment_events", {
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "restrict" }),
  paymentMode: text("payment_mode").$type<PaymentMode>().notNull().default("test"),
  accountId: text("account_id").notNull(), eventId: text("event_id").notNull(),
  eventType: text("event_type").notNull(), objectId: text("object_id").notNull(),
  outcome: text("outcome").notNull(), receivedAt: createdAt(),
}, t => [primaryKey({ name: "service_payment_events_mode_pk", columns: [t.workspaceId, t.accountId, t.paymentMode, t.eventId] }), check("service_payment_events_mode", sql`${t.paymentMode} in ('test','live')`)]).enableRLS();
