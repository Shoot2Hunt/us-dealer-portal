import type { Metadata } from "next";
import { Anton, Barlow_Condensed, Inter, Montserrat, Open_Sans, Oswald, Roboto, Roboto_Slab, Space_Mono } from "next/font/google";
import "./globals.css";
import { getSiteSettings, getThemeSettings } from "@/sanity/content";
import { getPluginSettings } from "@/lib/portal-data";
import { themeCss } from "@/lib/theme";
import { SitePlugins } from "@/components/site-plugins";
import { PageViewTracker } from "@/components/page-view-tracker";
import { ThemeScript } from "@/components/theme";

// Self-hosted by next/font. Every font the theme can pick is declared, but browsers only
// download the ones the page actually uses (Sanity → Appearance → Theme).
const roboto = Roboto({ subsets: ["latin"], variable: "--font-roboto", display: "swap" });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", display: "swap" });
const oswald = Oswald({ subsets: ["latin"], variable: "--font-oswald", display: "swap" });
const barlowCondensed = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-barlowCondensed", display: "swap" });
const robotoSlab = Roboto_Slab({ subsets: ["latin"], variable: "--font-robotoSlab", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-openSans", display: "swap" });
// The header menu's font (--font-nav in globals.css).
const spaceMono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-spaceMono", display: "swap" });
// Product page titles (--font-title in globals.css). Only used there, so not preloaded everywhere.
const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-anton", display: "swap", preload: false });
const fontVars = [roboto, montserrat, oswald, barlowCondensed, robotoSlab, inter, openSans, spaceMono, anton].map((f) => f.variable).join(" ");

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSiteSettings();
  return {
    title: s.portalName ?? "Dealer Portal",
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [theme, plugins] = await Promise.all([getThemeSettings(), getPluginSettings()]);
  const css = themeCss(theme);
  return (
    // suppressHydrationWarning: ThemeScript may add the "dark" class before React hydrates.
    <html lang="en" className={`${fontVars} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        {/* First, so the light/dark choice is applied before anything paints. */}
        <ThemeScript />
        {/*
          Theme colors, fonts and corners from Sanity (themeCss only emits validated values).
          `href` + `precedence` let React hoist this into <head> itself. Don't add a manual
          <head> here: it causes a hydration mismatch that drops the site's stylesheet.
        */}
        {css && (
          <style href="portal-theme" precedence="high">
            {css}
          </style>
        )}
        {children}
        <PageViewTracker />
        <SitePlugins analytics={plugins.analytics} consent={plugins.cookieConsent} />
      </body>
    </html>
  );
}
