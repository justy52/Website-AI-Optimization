import Link from "next/link";
import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "../site-chrome";
import { business } from "@/domain/intake/business";
import { audit, launch, monthlyPlans, usd } from "@/domain/public-site/offers";
import { businessStructuredData, jsonLd } from "@/domain/public-site/structured-data";

export const metadata: Metadata = {
  title: "Pricing | Virelantic",
  description: `Digital Visibility Audit ${usd(audit.price)} one time. Optimization Launch from ${usd(launch.priceFrom)}. Monthly website and AI optimization plans from ${usd(monthlyPlans[0].price)} per month.`,
  alternates: { canonical: `${business.origin}/pricing` },
};

const auditCovers = [
  "The pages and evidence sources agreed in your scope",
  "Titles, headings, links and business clarity",
  "Structured-data signals",
  "Robots and sitemap evidence where reachable",
  "The path from a service page to a call or enquiry",
  "Findings ranked Critical, High, Medium or Long-term",
  "Limits and evidence that was unavailable",
  "A written report reviewed by a person",
];

export default function PricingPage() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(businessStructuredData()) }} />
    <SiteHeader current="pricing" />
    <main id="content" tabIndex={-1}>
      <section className="vl-wrap vl-page-head">
        <h1>Clear pricing. Clear deliverables.</h1>
        <p className="vl-lead">Every engagement starts with an audit, so recommendations rest on evidence from your own website. No hidden retainers and no vague packages.</p>
      </section>

      <section className="vl-wrap vl-offer">
        <div>
          <h2>{audit.name}</h2>
          <span className="vl-amount">{usd(audit.price)}<small>one time</small></span>
          <p>{audit.summary}</p>
          <p>If you start an {launch.name} within 30 days, the full {usd(audit.price)} is credited toward it.</p>
          <Link className="vl-button" href="/#request">Request an audit</Link>
        </div>
        <div>
          <ul className="vl-checks">{auditCovers.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="vl-offer-note">Connected account data and specialist measurements are included only when access and scope are confirmed. See the <Link href="/audit-terms">service terms</Link>.</p>
        </div>
      </section>

      <section className="vl-wrap vl-offer">
        <div>
          <h2>{launch.name}</h2>
          <span className="vl-amount">from {usd(launch.priceFrom)}<small>one time</small></span>
          <p>{launch.summary}</p>
          <p>Most small-business projects fall between {usd(launch.priceFrom)} and {usd(launch.typicalTo)}, depending on the website, the number of locations and the work required.</p>
        </div>
        <div>
          <ul className="vl-checks">{launch.typicalWork.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="vl-offer-note">This is typical work, not a fixed list. Your quote names the exact work, price and dates before anything starts.</p>
        </div>
      </section>

      <section className="vl-section vl-band"><div className="vl-wrap">
        <div className="vl-section-intro">
          <h2>Monthly optimization plans</h2>
          <p>Ongoing monitoring, improvements and reporting once the foundations are in place. Each plan is set out in a written agreement before it begins.</p>
        </div>
        <div className="vl-plans">
          {monthlyPlans.map((plan) => <article className="vl-plan" key={plan.name}>
            <h3>{plan.name}</h3>
            <span className="vl-amount">{usd(plan.price)}<small>per month</small></span>
            <p>{plan.bestFor}</p>
            <ul>
              {plan.basis ? <li className="vl-plan-basis">{plan.basis}</li> : null}
              {plan.includes.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </article>)}
        </div>
      </div></section>

      <section className="vl-section vl-wrap vl-notes">
        <div>
          <h3>How the included hours work</h3>
          <p>The 2, 4 or 7 hours cover hands-on editing, development, configuration and review. Routine monitoring, analysis, drafting and reporting are part of the service and do not use them. Hours do not roll over unless your agreement says so, and work well beyond the plan is quoted separately.</p>
        </div>
        <div>
          <h3>What we do not promise</h3>
          <p>Search placement, AI answers and customer behaviour depend on factors outside our control, so no plan guarantees rankings, traffic, leads or revenue. Prices are in U.S. dollars for U.S. customers, plus any applicable tax stated in your offer.</p>
        </div>
      </section>

      <section className="vl-section vl-band"><div className="vl-wrap vl-closing">
        <h2>Start with the audit.</h2>
        <Link className="vl-button" href="/#request">Request an audit</Link>
      </div></section>
    </main>
    <SiteFooter />
  </>;
}
