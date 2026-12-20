import Link from "next/link";
import type { Metadata } from "next";

import { AuditRequestForm } from "./request-form";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { getIntakeConfig } from "@/server/intake-config";
import { business } from "@/domain/intake/business";
import { audit, launch, monthlyPlans, usd } from "@/domain/public-site/offers";
import { businessStructuredData, faqStructuredData, jsonLd } from "@/domain/public-site/structured-data";

// Served from the cache and re-rendered at most every five minutes, so the
// intake flag is still read at run time without rendering on every visit.
export const revalidate = 300;
export const metadata: Metadata = {
  title: "Virelantic | Know what to fix next",
  description: "A manually reviewed website and search fundamentals audit for U.S. businesses. US$495 one time, with scope and delivery date agreed before payment.",
  alternates: { canonical: business.origin },
};

const questions = [
  ["Does this request place an order?", "No. The Digital Visibility Audit is US$495 one time, plus any applicable tax identified in your offer. We agree the checks, exclusions, delivery date and terms before payment. After acceptance, the owner reviews a private Stripe invoice. This form takes no payment and creates no subscription."],
  ["What will you check?", "We agree the pages and evidence sources before work begins. Website clarity, search fundamentals, structured-data signals and the main customer journey can be included. Connected account data and specialist measurements are included only when access and scope are confirmed. The report identifies checked pages and dates, manual observations and unavailable evidence."],
  ["Will you make changes to my website?", "The audit provides findings and priorities. Implementation is quoted and authorized separately. You can share the recommendations with your current website provider."],
  ["What does AI readiness mean?", "It concerns how clearly your website explains your business and how accessible its information is. It does not guarantee inclusion or ranking in an AI answer. Any separately agreed AI-response observations identify their source, prompts and date; they are a sample, not universal visibility."],
  ["Can you guarantee more traffic or enquiries?", "No. Search placement, AI answers and customer behaviour depend on factors outside our control. Our commitment is to a clearly scoped review, evidence and practical recommendations."],
] as const;

export default function LandingPage() {
  const config = getIntakeConfig(process.env, false);
  const lowestPlan = Math.min(...monthlyPlans.map((plan) => plan.price));
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(businessStructuredData()) }} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(faqStructuredData(questions)) }} />
    <SiteHeader current="home" />
    <main id="content" tabIndex={-1}>
      <section className="vl-hero vl-wrap">
        <div>
          <h1>Know what to fix next.</h1>
          <p className="vl-lead">A clear audit of your website and search fundamentals, with practical recommendations for conversion and AI readiness.</p>
          <div className="vl-actions">
            <a className="vl-button" href="#request">Request an audit</a>
            <Link className="vl-button vl-button-quiet" href="/sample-report">See a sample report</Link>
          </div>
          <p className="vl-price"><strong>US${audit.price}</strong> one time for the {audit.name}</p>
          <p className="vl-fine">For U.S. customers. Any applicable tax is stated in your offer. Scope and delivery date are agreed before a private Stripe invoice. Implementation is quoted separately.</p>
        </div>
        <div className="vl-sheet" aria-label="Illustration of the report layout. No client results are shown.">
          <div className="vl-sheet-head"><strong>{audit.name}</strong><span>Report layout</span></div>
          <dl>
            <div className="vl-sheet-row"><dt>The evidence</dt><dd>What was checked, where and when.</dd></div>
            <div className="vl-sheet-row"><dt>The meaning</dt><dd>Findings connected to your website goals.</dd></div>
            <div className="vl-sheet-row">
              <dt>The priorities</dt><dd>What to address first, with a clear reason.</dd>
              <dd><ul className="vl-ladder" aria-label="Priority levels"><li>Critical</li><li>High</li><li>Medium</li><li>Long-term</li></ul></dd>
            </div>
            <div className="vl-sheet-row"><dt>The limits</dt><dd>Unavailable evidence and open questions.</dd></div>
          </dl>
          <p className="vl-sheet-note">This shows how a report is organized. It contains no client results.</p>
        </div>
      </section>

      <section className="vl-section vl-wrap" id="report">
        <div className="vl-section-intro">
          <h2>A useful next step, backed by evidence.</h2>
          <p>Understand what your site communicates, where a customer may get stuck, and which improvements deserve attention. Your review starts with an agreed scope.</p>
        </div>
        <div className="vl-columns">
          <article><h3>Can your site be understood?</h3><p>Review agreed pages for titles, headings, links, business clarity and structured-data signals. Record reachable robots and sitemap evidence where available.</p></article>
          <article><h3>Is the next action clear?</h3><p>Look at how a visitor moves from a service page to a call, appointment or enquiry. Separate manual observations from measured performance.</p></article>
          <article><h3>What should happen next?</h3><p>Receive a written report with evidence, limitations and practical recommendations. Checks that cannot be completed are disclosed, without invented scores.</p></article>
        </div>
      </section>

      <section className="vl-section vl-band" id="process"><div className="vl-wrap">
        <h2>Start with the site. Agree the details.</h2>
        <ol className="vl-steps">
          <li><h3>Tell us about your website</h3><p>Share your business, website and main goal. No account, payment details or passwords required.</p></li>
          <li><h3>Confirm the scope and date</h3><p>We review fit and confirm the checks, exclusions, price, delivery date and terms before payment.</p></li>
          <li><h3>Get findings and next steps</h3><p>After the agreed review, receive a report explaining the evidence and priorities. Decide separately how to implement the recommendations.</p></li>
        </ol>
      </div></section>

      <section className="vl-section vl-wrap" id="pricing">
        <div className="vl-section-intro">
          <h2>The audit stands on its own. What follows is your call.</h2>
          <p>Take the report to your current website provider, or have us carry out the work. Nothing after the audit starts automatically.</p>
        </div>
        <div className="vl-path">
          <div><h3>{audit.name}</h3><span className="vl-amount">{usd(audit.price)}<small>one time</small></span><p>Findings, evidence and priorities for your website.</p></div>
          <div><h3>{launch.name}</h3><span className="vl-amount">from {usd(launch.priceFrom)}<small>one time</small></span><p>We carry out the highest-value fixes from your audit.</p></div>
          <div><h3>Monthly plans</h3><span className="vl-amount">from {usd(lowestPlan)}<small>per month</small></span><p>Ongoing monitoring, improvements and a monthly report.</p></div>
        </div>
        <div className="vl-path-foot">
          <p>Launch projects and monthly plans are quoted and agreed in writing, separately from the audit.</p>
          <Link className="vl-button vl-button-quiet" href="/pricing">See full pricing</Link>
        </div>
      </section>

      <section className="vl-section vl-band"><div className="vl-wrap vl-about">
        <h2>A person reviews every report.</h2>
        <div>
          <p>Virelantic is run by Justin Fuchs in {business.location}. Software helps collect and organize the evidence. A person reviews each report before it reaches you.</p>
          <p>Search results and AI answers change, so we do not promise rankings, traffic or revenue. We promise a clearly scoped review, the evidence behind each finding, and recommendations you can act on.</p>
        </div>
      </div></section>

      <section className="vl-section vl-wrap vl-faq" id="questions">
        <h2>Clear from the start.</h2>
        <div>{questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden>+</span></summary><p>{answer}</p></details>)}</div>
      </section>

      <section className="vl-section vl-band" id="request"><div className="vl-wrap vl-request">
        <div>
          <h2>Let’s look at your website.</h2>
          <p className="vl-lead">Tell us what you want it to do better.</p>
          <p>The {audit.name} is <strong>US${audit.price} one time</strong>. We confirm the scope and delivery date before payment. This request does not place an order.</p>
          <p className="vl-fine">Please share only business contact details. Don’t include passwords, payment information or private customer data.</p>
        </div>
        <AuditRequestForm enabled={!!config && process.env.PUBLIC_INTAKE_ENABLED === "true"} />
      </div></section>
    </main>
    <SiteFooter />
  </>;
}
