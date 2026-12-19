import { describe, expect, it } from "vitest";

import { audit, monthlyPlans, usd } from "./offers";
import { businessStructuredData, faqStructuredData, jsonLd } from "./structured-data";

describe("public structured data", () => {
  it("describes the business and every public offer in U.S. dollars", () => {
    const data = businessStructuredData();
    expect(data["@type"]).toBe("ProfessionalService");
    expect(data.makesOffer).toHaveLength(2 + monthlyPlans.length);
    expect(data.makesOffer[0]).toMatchObject({ name: audit.name, price: 495, priceCurrency: "USD" });
    expect(data.makesOffer.at(-1)).toMatchObject({ priceSpecification: { price: 2000, unitCode: "MON" } });
  });

  it("maps questions to FAQ entries", () => {
    const data = faqStructuredData([["Q?", "A."]]);
    expect(data.mainEntity).toEqual([{ "@type": "Question", name: "Q?", acceptedAnswer: { "@type": "Answer", text: "A." } }]);
  });

  it("escapes markup so content cannot close the script tag", () => {
    expect(jsonLd({ text: "</script><b>" })).not.toContain("<");
  });

  it("formats whole-dollar prices", () => {
    expect(usd(1250)).toBe("$1,250");
  });
});
