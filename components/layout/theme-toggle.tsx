"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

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
}

function setStorageUnavailable(unavailable: boolean) {
  if (unavailable) {
    document.documentElement.dataset.themeStorage = "unavailable";
  } else {
    delete document.documentElement.dataset.themeStorage;
  }
}

export function ThemeToggle() {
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
        className="grid size-9 place-items-center rounded-md border border-[var(--border)] text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
        onClick={toggleTheme}
        title={`Switch to ${nextTheme} theme`}
        type="button"
      >
        {theme === "dark" ? (
          <Sun aria-hidden="true" className="size-4" />
        ) : (
          <Moon aria-hidden="true" className="size-4" />
        )}
      </button>
      {storageUnavailable && (
        <span className="sr-only" role="status">
          Theme preference could not be saved in this browser.
        </span>
      )}
    </>
  );
}
