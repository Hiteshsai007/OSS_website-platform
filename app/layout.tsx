import type { Metadata } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { Suspense, type ReactNode } from "react";
import "lenis/dist/lenis.css";
import { PrivacyAnalytics } from "@/components/analytics/privacy-analytics";
import { AuthSessionProvider } from "@/components/auth/auth-session-provider";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { SmoothScroll } from "@/components/motion/lazy-scroll";
import { getPrivacyAnalyticsConfig } from "@/lib/privacy-analytics";
import "./globals.css";

// `display: swap` keeps text paintable with the fallback face, so a slow font
// fetch does not hold the homepage LCP element (Lighthouse budget: 2800 ms).
const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-sans-family",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const bricolageGrotesque = Bricolage_Grotesque({
  variable: "--font-display-family",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono-family",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  preload: false,
});

function getMetadataBase(): URL | undefined {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) return undefined;
  try {
    return new URL(siteUrl);
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  title: {
    default: "OSS Club | Sai Vidya Institute of Technology",
    template: "%s | OSS Club",
  },
  description: "The official open-source community of Sai Vidya Institute of Technology.",
  icons: {
    icon: "/assets/brand/icon.png",
    apple: "/assets/brand/icon.png",
  },
  openGraph: {
    type: "website",
    siteName: "OSS Club | Sai Vidya Institute of Technology",
    title: "OSS Club | Sai Vidya Institute of Technology",
    description: "The official open-source community of Sai Vidya Institute of Technology.",
    images: [{ url: "/assets/brand/logo.png", width: 512, height: 512, alt: "OSS Club emblem" }],
  },
};

const themeInitScript = `(function(){try{var t=localStorage.getItem("oss-club-theme");if(t==="light"){document.documentElement.classList.add("light");document.documentElement.style.colorScheme="light";}else{document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const privacyAnalyticsConfig = getPrivacyAnalyticsConfig();

  return (
    <html
      className={`${plusJakartaSans.variable} ${bricolageGrotesque.variable} ${jetbrainsMono.variable} h-full antialiased`}
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="flex min-h-full flex-col">
        <SmoothScroll />
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <AuthSessionProvider>
          <Suspense fallback={null}>
            <MaintenanceBanner />
          </Suspense>
          {children}
        </AuthSessionProvider>
        {privacyAnalyticsConfig ? (
          <Suspense fallback={null}>
            <PrivacyAnalytics config={privacyAnalyticsConfig} />
          </Suspense>
        ) : null}
      </body>
    </html>
  );
}
