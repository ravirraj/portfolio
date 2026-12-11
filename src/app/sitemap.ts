import type { MetadataRoute } from "next";
import { PORTFOLIO } from "@/data/portfolio";
import { getAllProjects } from "@/lib/projects";

export default function sitemap(): MetadataRoute.Sitemap {
  const projectUrls: MetadataRoute.Sitemap = getAllProjects().map((project) => ({
    url: `${PORTFOLIO.siteUrl}/projects/${project.slug}`,
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  return [
    {
      url: PORTFOLIO.siteUrl,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${PORTFOLIO.siteUrl}/projects`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${PORTFOLIO.siteUrl}/resume`,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    ...projectUrls,
  ];
}
