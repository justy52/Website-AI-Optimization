import { business } from "@/domain/intake/business";
import { audit, launch, monthlyPlans, usd } from "@/domain/public-site/offers";

/** Plain-language summary of the public site for AI assistants (llmstxt.org). */
export function GET() {
  const origin = business.origin;
  const plans = monthlyPlans.map((plan) => `- ${plan.name}: ${usd(plan.price)} per month. ${plan.bestFor}`).join("\n");
  const body = `# Virelantic

> Website, search and AI readiness audits and ongoing optimization for U.S. small businesses. Operated by Justin Fuchs in ${business.location}.

Virelantic reviews how clearly a business website can be found, understood and acted on by customers, search engines and AI assistants. Every engagement starts with a manually reviewed audit. Virelantic does not guarantee rankings, AI-answer inclusion, traffic, leads or revenue.

## Services and prices (U.S. dollars)

- ${audit.name}: ${usd(audit.price)} one time. ${audit.summary}
- ${launch.name}: from ${usd(launch.priceFrom)} one time. ${launch.summary}
${plans}

## Pages

- [Home](${origin}/): what the audit covers, how it works and how to request one
- [Pricing](${origin}/pricing): the audit, the Optimization Launch and monthly plans
- [Sample report](${origin}/sample-report): how a report is organized, using a fictional business
- [Service terms](${origin}/audit-terms): scope, delivery and payment terms for the audit
- [Cancellation and refunds](${origin}/refunds)
- [Privacy notice](${origin}/privacy)

## Contact

- Email: ${business.email}
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
