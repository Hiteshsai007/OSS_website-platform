"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getPlausibleExcludeAttribute,
  isPrivacyAnalyticsAllowedPath,
  type PrivacyAnalyticsConfig,
} from "@/lib/privacy-analytics";

type PlausibleFn = (
  eventName: string,
  options?: {
    u?: string;
  },
) => void;

type UmamiTracker = {
  track: (
    payload: (props: Record<string, unknown>) => Record<string, unknown>,
  ) => void;
};

type AnalyticsWindow = Window & {
  doNotTrack?: string;
  plausible?: PlausibleFn;
  umami?: UmamiTracker;
};

function subscribeNoop() {
  return () => undefined;
}

function getClientTrackingAllowed(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const dnt =
    navigator.doNotTrack ??
    (window as AnalyticsWindow).doNotTrack ??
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
  const [scriptLoaded, setScriptLoaded] = useState(false);
  const lastTrackedPathRef = useRef<string | null>(null);

  const isAllowedPath = isPrivacyAnalyticsAllowedPath(pathname);

  const sendFilteredPageview = useCallback(
    (currentPath: string | null) => {
      if (!config || !browserAllowsTracking || !isPrivacyAnalyticsAllowedPath(currentPath)) {
        lastTrackedPathRef.current = null;
        return;
      }

      if (!currentPath || lastTrackedPathRef.current === currentPath) {
        return;
      }

      const win = window as AnalyticsWindow;
      if (config.provider === "plausible") {
        if (typeof win.plausible === "function") {
          // Send only origin + pathname (never query parameters or hash fragments).
          win.plausible("pageview", { u: `${win.location.origin}${currentPath}` });
          lastTrackedPathRef.current = currentPath;
        }
        return;
      }

      if (typeof win.umami?.track === "function") {
        win.umami.track((props) => ({
          ...props,
          url: currentPath,
        }));
        lastTrackedPathRef.current = currentPath;
      }
    },
    [browserAllowsTracking, config],
  );

  useEffect(() => {
    if (!isAllowedPath) {
      lastTrackedPathRef.current = null;
      return;
    }
    if (scriptLoaded) {
      sendFilteredPageview(pathname);
    }
  }, [isAllowedPath, pathname, scriptLoaded, sendFilteredPageview]);

  if (!config || !browserAllowsTracking || !isAllowedPath) {
    return null;
  }

  const handleLoad = () => {
    setScriptLoaded(true);
    sendFilteredPageview(pathname);
  };

  if (config.provider === "plausible") {
    return (
      <Script
        data-domain={config.domain}
        data-exclude={getPlausibleExcludeAttribute()}
        defer
        id="oss-privacy-analytics-plausible"
        onLoad={handleLoad}
        src={config.scriptUrl}
        strategy="afterInteractive"
      />
    );
  }

  return (
    <Script
      data-auto-track="false"
      data-do-not-track="true"
      data-exclude-hash="true"
      data-exclude-search="true"
      data-website-id={config.websiteId}
      defer
      id="oss-privacy-analytics-umami"
      onLoad={handleLoad}
      src={config.scriptUrl}
      strategy="afterInteractive"
    />
  );
}
