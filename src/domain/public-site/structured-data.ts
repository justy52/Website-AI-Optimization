import { business } from "@/domain/intake/business";
import { audit, launch, monthlyPlans } from "./offers";

type Question = readonly [question: string, answer: string];

/** schema.org description of the business and what it sells. */
export function businessStructuredData() {
  const offer = (name: string, description: string, price: number, unit?: "MON") => ({
    "@type": "Offer",
    name,
    description,
    priceCurrency: "USD",
    ...(unit
      ? { priceSpecification: { "@type": "UnitPriceSpecification", price, priceCurrency: "USD", unitCode: unit } }
      : { price }),
    url: `${business.origin}/pricing`,
  });
  return {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "@id": `${business.origin}/#business`,
    name: "Virelantic",
    url: business.origin,
    logo: `${business.origin}/virelantic-logo.svg`,
    email: business.email,
    slogan: "Know what to fix next.",
    description: "Website, search and AI readiness audits and ongoing optimization for U.S. small businesses.",
    founder: { "@type": "Person", name: "Justin Fuchs" },
    address: { "@type": "PostalAddress", addressRegion: "UT", addressCountry: "US" },
    areaServed: { "@type": "Country", name: "United States" },
    knowsAbout: ["Website audits", "Search engine optimization", "Local search", "Structured data", "AI search readiness", "Conversion optimization"],
    makesOffer: [
      offer(audit.name, audit.summary, audit.price),
      offer(launch.name, launch.summary, launch.priceFrom),
      ...monthlyPlans.map((plan) => offer(`${plan.name} monthly plan`, plan.bestFor, plan.price, "MON")),
    ],
  };
}

export function faqStructuredData(questions: readonly Question[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: questions.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
  };
}

/** Serialize for an inline script tag; "<" is escaped so content can never close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
