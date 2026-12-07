import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense, type ReactNode } from "react";
import { PrivacyAnalytics } from "@/components/analytics/privacy-analytics";
import { AuthSessionProvider } from "@/components/auth/auth-session-provider";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { getPrivacyAnalyticsConfig } from "@/lib/privacy-analytics";
import "./globals.css";

const plusJakartaSans = localFont({
  src: "../public/assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  display: "optional",
  variable: "--font-sans-family",
  weight: "400 600",
});

const bricolageGrotesque = localFont({
  src: "../public/assets/fonts/bricolage-grotesque-latin-wght-normal.woff2",
  display: "optional",
  variable: "--font-display-family",
  weight: "600 700",
  preload: false,
});

const jetbrainsMono = localFont({
  src: "../public/assets/fonts/jetbrains-mono-latin-wght-normal.woff2",
  display: "optional",
  variable: "--font-mono-family",
  weight: "400 500",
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
