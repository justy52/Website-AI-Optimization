import Link from "next/link";
import type { Metadata } from "next";

import { SiteFooter, SiteHeader } from "../site-chrome";
import { business } from "@/domain/intake/business";
import { audit } from "@/domain/public-site/offers";

export const metadata: Metadata = {
  title: "Sample report | Virelantic",
  description: "See how a Digital Visibility Audit report is organized: scope, evidence, ranked findings, recommended actions and limits. The example business is fictional.",
  alternates: { canonical: `${business.origin}/sample-report` },
};

type Priority = "Critical" | "High" | "Medium" | "Long-term";

// Every detail below is invented to show the report's shape. It describes no
// real business and no real measurement.
const findings: readonly { priority: Priority; title: string; evidence: string; why: string; action: string }[] = [
  {
    priority: "Critical",
    title: "The quote request form does not confirm that it was sent",
    evidence: "Manual test on the Contact page, phone and desktop. After pressing Send, the page reloads with empty fields and no message.",
    why: "A visitor cannot tell whether the request arrived, so some will leave or call a competitor instead.",
    action: "Show a clear confirmation after sending, and email a copy of each request to a monitored inbox.",
  },
  {
    priority: "High",
    title: "Five service pages share the same page title",
    evidence: "Page titles recorded for the 8 agreed pages. Drain cleaning, water heaters, repiping, leak repair and emergency service all use “Services | Example Plumbing Co.”",
    why: "Search engines and AI assistants use the title to tell pages apart. Identical titles make it harder to match a page to a specific search.",
    action: "Give each service page its own title naming the service and the service area.",
  },
  {
    priority: "Medium",
    title: "No structured data describes the business",
    evidence: "Page source reviewed on the home and contact pages. No LocalBusiness markup was found.",
    why: "Structured data states the business name, phone, hours and service area in a form machines read reliably.",
    action: "Add LocalBusiness markup to the home page, matching the details shown on the site.",
  },
  {
    priority: "Long-term",
    title: "Common customer questions are not answered on the site",
    evidence: "Manual review of the 8 agreed pages. Pricing approach, response times and service area are not stated anywhere.",
    why: "Clear answers help visitors decide, and give search engines and AI assistants accurate text to draw on.",
    action: "Add a short questions section to each main service page, written from real customer calls.",
  },
];

export default function SampleReportPage() {
  return <>
    <SiteHeader current="sample" />
    <main id="content" tabIndex={-1}>
      <section className="vl-wrap vl-page-head">
        <h1>What a report looks like.</h1>
        <p className="vl-lead">This example shows how findings are organized and explained. The business is fictional and so is every detail in it. Your report covers the pages and checks agreed in your own scope.</p>
      </section>

      <section className="vl-wrap vl-sample">
        <article className="vl-report" aria-label="Sample report for a fictional business">
          <header className="vl-report-head">
            <div><p className="vl-report-kind">{audit.name}</p><h2>Example Plumbing Co.</h2></div>
            <p className="vl-report-flag">Sample. Fictional business.</p>
          </header>

          <section>
            <h3>What was checked</h3>
            <dl className="vl-report-facts">
              <div><dt>Pages</dt><dd>8 agreed pages: home, 5 service pages, about and contact</dd></div>
              <div><dt>Sources</dt><dd>Public pages and page source, reviewed by hand on phone and desktop</dd></div>
              <div><dt>Observed</dt><dd>A single review date, stated in every real report</dd></div>
            </dl>
          </section>

          <section>
            <h3>Summary</h3>
            <p>The site explains the services clearly and loads without errors on the pages reviewed. The main risk is the quote form, which gives no confirmation. After that, the largest gains are in helping search engines and AI assistants tell the service pages apart and read the business details.</p>
          </section>

          <section>
            <h3>Findings, in the order to address them</h3>
            <ol className="vl-findings">
              {findings.map((finding) => <li key={finding.title}>
                <p className="vl-finding-priority" data-priority={finding.priority}>{finding.priority}</p>
                <h4>{finding.title}</h4>
                <dl>
                  <div><dt>Evidence</dt><dd>{finding.evidence}</dd></div>
                  <div><dt>Why it matters</dt><dd>{finding.why}</dd></div>
                  <div><dt>Recommended action</dt><dd>{finding.action}</dd></div>
                </dl>
              </li>)}
            </ol>
          </section>

          <section>
            <h3>Limits of this review</h3>
            <p>Analytics, Search Console and Google Business Profile were outside this example scope, so no traffic, ranking or enquiry numbers are reported. Page speed was not measured. AI-answer observations were not included.</p>
          </section>
        </article>

        <aside className="vl-sample-aside">
          <h2>How to read it</h2>
          <p>Each finding states what was seen, why it matters to the business, and what to do. Findings are ranked so you know where to start.</p>
          <p>Anything that could not be checked is listed, without invented scores.</p>
          <Link className="vl-button" href="/#request">Request an audit</Link>
          <p className="vl-fine">US${audit.price} one time. Scope and delivery date are agreed before payment.</p>
        </aside>
      </section>
    </main>
    <SiteFooter />
  </>;
}
