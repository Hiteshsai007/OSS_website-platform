import { cn } from "@/components/ui/cn";

export function PendingIndicator({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-grid size-4 grid-cols-3 gap-0.5", className)}
    >
      <span className="rounded-[1px] bg-current opacity-90 motion-safe:animate-pulse" />
      <span className="rounded-[1px] bg-current opacity-50 motion-safe:animate-pulse [animation-delay:120ms]" />
      <span className="rounded-[1px] bg-current opacity-90 motion-safe:animate-pulse [animation-delay:240ms]" />
      <span className="rounded-[1px] bg-current opacity-50 motion-safe:animate-pulse [animation-delay:240ms]" />
      <span className="rounded-[1px] bg-current opacity-95 motion-safe:animate-pulse [animation-delay:120ms]" />
      <span className="rounded-[1px] bg-current opacity-50 motion-safe:animate-pulse" />
      <span className="rounded-[1px] bg-current opacity-90 motion-safe:animate-pulse [animation-delay:120ms]" />
      <span className="rounded-[1px] bg-current opacity-50 motion-safe:animate-pulse [animation-delay:240ms]" />
      <span className="rounded-[1px] bg-current opacity-90 motion-safe:animate-pulse" />
    </span>
  );
}
