"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/components/ui/cn";

/**
 * A small disclosure used by the issue tracker filter bar.
 *
 * It intentionally does not try to be a full dialog: it renders the trigger and
 * the panel, moves focus into the panel on open, closes on Escape or a click
 * outside while returning focus to the trigger, and closes when focus leaves
 * the trigger/panel pair. That is the keyboard contract an inline filter menu
 * in a toolbar needs, without a portal or focus trap.
 */
export function FilterPopover({
  label,
  triggerLabel,
  triggerIcon,
  isActive = false,
  activeCount = 0,
  panelLabel,
  panelClassName,
  /**
   * Which trigger edge the panel is anchored to. `left` suits the first
   * trigger in a row; triggers further along open from their `right` edge so
   * the 288px panel grows leftwards and stays on screen.
   */
  panelAlign = "left",
  initiallyOpen = false,
  onOpenChange,
  children,
}: {
  label: string;
  triggerLabel: string;
  triggerIcon?: React.ReactNode;
  isActive?: boolean;
  activeCount?: number;
  panelLabel?: string;
  panelClassName?: string;
  panelAlign?: "left" | "right";
  initiallyOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent | MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    // Focus the first control so keyboard users land inside the menu instead of
    // having to tab back through the trigger.
    const firstControl = panelRef.current?.querySelector<HTMLElement>(
      "select, input, button:not([disabled]), a[href]",
    );
    firstControl?.focus();

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  /**
   * Focus leaving the disclosure closes it. This listens on the container, not
   * the panel, so tabbing backwards out of the trigger (Shift+Tab past it) is
   * detected too; `relatedTarget` keeps focus movement between the trigger and
   * the panel from closing the menu the user is still using.
   */
  function handleFocusDeparture(event: React.FocusEvent<HTMLDivElement>) {
    if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
      setOpen(false);
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="relative" onBlur={handleFocusDeparture} ref={containerRef}>
      <button
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        aria-label={label}
        className={cn(
          "inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors",
          isActive
            ? "border-accent-fg/60 bg-accent/10 text-accent-fg"
            : "border-border bg-surface text-muted hover:border-accent-fg/40 hover:text-foreground",
        )}
        onClick={() => setOpen((current) => !current)}
        ref={triggerRef}
        type="button"
      >
        {triggerIcon}
        <span>{triggerLabel}</span>
        {activeCount > 0 ? (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-accent-solid px-1.5 font-mono text-[11px] text-white">
            {activeCount}
          </span>
        ) : null}
        <span aria-hidden="true" className="text-[10px] leading-none">
          ▾
        </span>
      </button>

      {open ? (
        <div
          aria-label={panelLabel ?? `${triggerLabel} filters`}
          className={cn(
            // Anchored to the trigger edge but always clamped to the viewport.
            // `w-72` plus `left-0` overflows once the trigger is not first in
            // its wrapped row, so later triggers anchor to their right edge and
            // `max-w` keeps every panel inside a 320px screen.
            "absolute top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-surface-elevated p-3 shadow-[var(--shadow-elevated)]",
            panelAlign === "right" ? "right-0" : "left-0",
            panelClassName,
          )}
          id={panelId}
          onKeyDown={handlePanelKeyDown}
          ref={panelRef}
          role="group"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
