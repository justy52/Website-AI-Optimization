/**
 * Public prices and package contents, taken from
 * docs/24 - Public Website Pricing Reference. Change them there first.
 * Amounts are whole U.S. dollars.
 */

export const audit = {
  name: "Digital Visibility Audit",
  price: 495,
  summary: "A manually reviewed written report on your website and search fundamentals, with practical priorities.",
} as const;

export const launch = {
  name: "Optimization Launch",
  priceFrom: 1500,
  typicalTo: 3500,
  summary: "A one-time project that carries out the highest-value fixes from your audit.",
  typicalWork: [
    "Technical SEO cleanup",
    "Analytics and Search Console setup",
    "Sitemap, indexing and robots.txt review",
    "Page titles and meta descriptions",
    "Heading structure and internal links",
    "Schema markup",
    "Google Business Profile improvements",
    "Calls to action and contact forms",
    "Service and location page improvements",
    "Trust signals and FAQ content",
    "AI and entity clarity improvements",
    "Basic reporting and tracking setup",
  ],
} as const;

export type MonthlyPlan = {
  name: string;
  price: number;
  bestFor: string;
  basis: string | null;
  includes: readonly string[];
};

export const monthlyPlans: readonly MonthlyPlan[] = [
  {
    name: "Essentials",
    price: 750,
    bestFor: "For smaller local businesses that want their website and visibility maintained and steadily improved.",
    basis: null,
    includes: [
      "Up to 2 hours of hands-on website work each month",
      "Website health and technical SEO monitoring",
      "Search Console and keyword tracking",
      "Google Business Profile monitoring",
      "AI visibility monitoring",
      "Basic competitor monitoring",
      "1 existing page optimized each month",
      "Monthly report with priorities",
    ],
  },
  {
    name: "Growth",
    price: 1250,
    bestFor: "For established local businesses that want active growth across search, content and conversions.",
    basis: "Everything in Essentials, plus",
    includes: [
      "Up to 4 hours of hands-on website work each month",
      "1 major content piece each month, such as a new service or location page",
      "Competitor analysis and deeper keyword tracking",
      "Local SEO improvements and citation monitoring",
      "Ongoing conversion and contact-form improvements",
      "AI answer visibility monitoring",
      "Entity, FAQ and structured content improvements",
      "Lead and conversion tracking improvements",
    ],
  },
  {
    name: "Pro",
    price: 2000,
    bestFor: "For businesses in competitive markets or expanding into new service areas.",
    basis: "Everything in Growth, plus",
    includes: [
      "Up to 7 hours of hands-on website and development work each month",
      "2 major content pieces each month",
      "2 existing pages optimized each month",
      "Content-gap analysis and expanded keyword strategy",
      "Backlink and citation opportunity research",
      "Expanded AI visibility testing",
      "Landing-page and call-to-action testing",
      "Quarterly strategy, competitor and conversion reviews",
    ],
  },
];

export function usd(amount: number): string {
  return `$${amount.toLocaleString("en-US")}`;
}
