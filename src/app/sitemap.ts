import type { MetadataRoute } from "next";

import { publicIndexablePaths, publicSiteOrigin } from "@/domain/public-site/indexing";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = publicSiteOrigin();
  if (!origin) return [];
  return publicIndexablePaths.map((path) => ({
    url: `${origin}${path === "/" ? "" : path}`,
    changeFrequency: path === "/" ? "weekly" : "yearly",
    priority: path === "/" ? 1 : path === "/pricing" || path === "/sample-report" ? 0.8 : 0.3,
  }));
}
