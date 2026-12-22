import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo/meta";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Ağır SEO/AI tarayıcıları: siteye değer katmıyor, sunucu kotası yiyor
      {
        userAgent: [
          "AhrefsBot",
          "SemrushBot",
          "MJ12bot",
          "DotBot",
          "BLEXBot",
          "PetalBot",
          "DataForSeoBot",
          "Bytespider",
          "GPTBot",
          "CCBot",
          "ClaudeBot",
          "Amazonbot",
          "meta-externalagent",
        ],
        disallow: "/",
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/admin/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
