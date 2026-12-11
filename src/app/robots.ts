import type { MetadataRoute } from "next";
import { PORTFOLIO } from "@/data/portfolio";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    sitemap: `${PORTFOLIO.siteUrl}/sitemap.xml`,
  };
}
