import { cn } from "@/components/ui/cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-surface-elevated/80", className)}
    />
  );
}
