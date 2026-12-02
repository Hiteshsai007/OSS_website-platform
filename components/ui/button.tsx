import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { PendingIndicator } from "@/components/ui/pending-indicator";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-accent-solid text-white hover:bg-accent-solid-hover active:translate-y-px",
  secondary:
    "border border-border bg-surface text-foreground hover:border-accent-fg/60 hover:bg-surface-elevated active:translate-y-px",
  outline:
    "border border-border bg-transparent text-foreground hover:bg-surface active:translate-y-px",
  ghost:
    "text-muted hover:bg-surface hover:text-foreground active:translate-y-px",
  destructive:
    "border border-danger/50 bg-danger-bg text-danger-fg hover:border-danger hover:bg-danger/20 active:translate-y-px",
  link:
    "text-accent-fg hover:underline px-0 min-h-0",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-10 px-3 text-sm",
  md: "min-h-11 px-4 text-sm",
  lg: "min-h-12 px-5 text-sm sm:text-base",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-[color,background-color,border-color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
    variantClasses[variant],
    variant !== "link" && sizeClasses[size],
    className,
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, className })}
      disabled={disabled || loading}
      type={type}
      {...props}
    >
      {loading ? <PendingIndicator /> : null}
      {children}
    </button>
  );
}
