"use client";

import { useSyncExternalStore } from "react";

function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const snapshot = () => document.documentElement.classList.contains("light");

/** Follow the existing theme switch, including initialization and later changes. */
export function useLightMode() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
