import type { MetadataRoute } from "next";
import { loginConfig } from "../lib/auth";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", ...(loginConfig().enabled ? { disallow: "/" } : { allow: "/" }) } };
}
