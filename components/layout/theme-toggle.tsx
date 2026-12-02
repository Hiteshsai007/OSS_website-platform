"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { cn } from "@/components/ui/cn";

type Theme = "dark" | "light";

const THEME_STORAGE_KEY = "oss-club-theme";

function subscribeToDocument(_callback: () => void) {
  const observer = new MutationObserver(_callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme-storage"],
  });
  return () => observer.disconnect();
}

function getThemeSnapshot(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

function getServerThemeSnapshot(): Theme {
  return "dark";
}

function getStorageUnavailableSnapshot() {
  return document.documentElement.dataset.themeStorage === "unavailable";
}

function getServerStorageUnavailableSnapshot() {
  return false;
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("light", theme === "light");
  document.documentElement.style.colorScheme = theme;
}

function setStorageUnavailable(unavailable: boolean) {
  if (unavailable) {
    document.documentElement.dataset.themeStorage = "unavailable";
  } else {
    delete document.documentElement.dataset.themeStorage;
  }
}

export function ThemeToggle({
  showLabel = false,
  className,
}: {
  showLabel?: boolean;
  className?: string;
}) {
  const theme = useSyncExternalStore(subscribeToDocument, getThemeSnapshot, getServerThemeSnapshot);
  const storageUnavailable = useSyncExternalStore(
    subscribeToDocument,
    getStorageUnavailableSnapshot,
    getServerStorageUnavailableSnapshot,
  );

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      applyTheme(savedTheme === "light" ? "light" : "dark");
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }
  }, []);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      setStorageUnavailable(false);
    } catch {
      setStorageUnavailable(true);
    }
  }

  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <>
      <button
        aria-label={`Switch to ${nextTheme} theme`}
        aria-pressed={theme === "light"}
        className={cn(
          "inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md border border-border bg-surface text-muted transition-colors duration-150 hover:border-accent-fg/50 hover:bg-surface-elevated hover:text-foreground",
          showLabel ? "px-3 text-sm font-medium" : "size-10",
          className,
        )}
        onClick={toggleTheme}
        title={`Switch to ${nextTheme} theme`}
        type="button"
      >
        {theme === "dark" ? (
          <Sun aria-hidden="true" className="size-4 shrink-0" />
        ) : (
          <Moon aria-hidden="true" className="size-4 shrink-0" />
        )}
        {showLabel ? (
          <span>{theme === "dark" ? "Light theme" : "Dark theme"}</span>
        ) : null}
      </button>
      {storageUnavailable && (
        <span className="sr-only" role="status">
          Theme preference could not be saved in this browser.
        </span>
      )}
    </>
  );
}
