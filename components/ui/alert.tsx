import type { ReactNode } from "react";
import { AlertTriangle, CircleAlert, CircleCheck, Info } from "lucide-react";
import { cn } from "@/components/ui/cn";

type AlertVariant = "info" | "success" | "warning" | "error";

const variantStyles: Record<AlertVariant, { container: string; icon: typeof Info; role: "status" | "alert" }> = {
  info: {
    container: "border-border bg-surface text-foreground",
    icon: Info,
    role: "status",
  },
  success: {
    container: "border-success/40 bg-success-bg text-success-fg",
    icon: CircleCheck,
    role: "status",
  },
  warning: {
    container: "border-warning/40 bg-warning-bg text-warning-fg",
    icon: AlertTriangle,
    role: "status",
  },
  error: {
    container: "border-danger/50 bg-danger-bg text-danger-fg",
    icon: CircleAlert,
    role: "alert",
  },
};

export function Alert({
  variant = "info",
  title,
  children,
  className,
}: {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const { container, icon: Icon, role } = variantStyles[variant];

  return (
    <div
      aria-live={role === "alert" ? "assertive" : "polite"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-6",
        container,
        className,
      )}
      role={role}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}
