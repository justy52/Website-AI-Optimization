import Image from "next/image";
import Link from "next/link";

import { business } from "@/domain/intake/business";

type Section = "home" | "pricing" | "sample";

/** Header shared by the public marketing pages. */
export function SiteHeader({ current }: { current: Section }) {
  const home = current === "home" ? "" : "/";
  return <>
    <a className="vl-skip" href="#content">Skip to content</a>
    <header className="vl-header vl-wrap">
      <Link href="/" aria-label="Virelantic home"><Image src="/virelantic-logo.svg" alt="Virelantic" width={190} height={51} priority /></Link>
      <nav aria-label="Main navigation">
        <a href={`${home}#report`}>What you get</a>
        <a href={`${home}#process`}>How it works</a>
        <Link href="/pricing" aria-current={current === "pricing" ? "page" : undefined}>Pricing</Link>
        <a href={`${home}#questions`}>Questions</a>
        <a className="vl-button vl-button-small" href={`${home}#request`}>Request an audit</a>
      </nav>
    </header>
  </>;
}

export function SiteFooter() {
  return <footer className="vl-footer vl-wrap">
    <div>
      <Image src="/virelantic-logo.svg" alt="Virelantic" width={165} height={45} />
      <p>{business.seller}</p>
      <p>{business.location}. Serving U.S. customers.</p>
      <a href={`mailto:${business.email}`}>{business.email}</a>
    </div>
    <nav aria-label="Footer">
      <Link href="/pricing">Pricing</Link>
      <Link href="/sample-report">Sample report</Link>
      <Link href="/privacy">Privacy notice</Link>
      <Link href="/audit-terms">Service terms</Link>
      <Link href="/refunds">Cancellation and refunds</Link>
      <Link href="/dashboard">Operator sign in</Link>
    </nav>
  </footer>;
}
