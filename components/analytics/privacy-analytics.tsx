"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useSyncExternalStore } from "react";
import {
  isPrivacyAnalyticsAllowedPath,
  type PrivacyAnalyticsConfig,
} from "@/lib/privacy-analytics";

function subscribeNoop() {
  return () => undefined;
}

function getClientTrackingAllowed(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const dnt =
    navigator.doNotTrack ??
    (window as Window & { doNotTrack?: string }).doNotTrack ??
    null;
  return dnt !== "1" && dnt !== "yes";
}

function getServerTrackingAllowed(): boolean {
  return false;
}

export function PrivacyAnalytics({
  config,
}: {
  config: PrivacyAnalyticsConfig | null;
}) {
  const pathname = usePathname();
  const browserAllowsTracking = useSyncExternalStore(
    subscribeNoop,
    getClientTrackingAllowed,
    getServerTrackingAllowed,
  );

  if (!config || !browserAllowsTracking || !isPrivacyAnalyticsAllowedPath(pathname)) {
    return null;
  }

  if (config.provider === "plausible") {
    return (
      <Script
        data-domain={config.domain}
        defer
        id="oss-privacy-analytics-plausible"
        src={config.scriptUrl}
        strategy="afterInteractive"
      />
    );
  }

  return (
    <Script
      data-do-not-track="true"
      data-website-id={config.websiteId}
      defer
      id="oss-privacy-analytics-umami"
      src={config.scriptUrl}
      strategy="afterInteractive"
    />
  );
}
