import Image from "next/image";
import Link from "next/link";
import { cn } from "@/components/ui/cn";

const lockupDimensions = {
  sm: { px: 56, className: "size-14" },
  md: { px: 64, className: "size-14 sm:size-16" },
  lg: { px: 72, className: "size-[72px]" },
} as const;

export function BrandLockup({
  size = "md",
  href = "/",
  showSublabel = false,
  priority = false,
  className,
}: {
  size?: keyof typeof lockupDimensions;
  href?: string | null;
  showSublabel?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const dim = lockupDimensions[size];
  const inner = (
    <>
      <span className={cn("relative shrink-0", dim.className)}>
        <Image
          alt=""
          className="size-full object-contain"
          height={dim.px}
          priority={priority}
          sizes="72px"
          src="/assets/brand/logo.png"
          width={dim.px}
        />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="whitespace-nowrap font-display text-base font-bold tracking-tight text-foreground">
          OSS Club
        </span>
        {showSublabel ? (
          <span className="hidden whitespace-nowrap font-sans text-[11px] font-medium tracking-wide text-muted sm:block">
            SVIT Bengaluru
          </span>
        ) : null}
      </span>
    </>
  );

  if (href === null) {
    return <span className={cn("inline-flex shrink-0 items-center gap-3.5", className)}>{inner}</span>;
  }

  return (
    <Link
      aria-label="OSS Club home"
      className={cn("inline-flex min-h-11 shrink-0 items-center gap-3.5", className)}
      href={href}
    >
      {inner}
    </Link>
  );
}

export function HeroEmblem({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative mx-auto hidden size-48 place-items-center sm:grid lg:size-[208px]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--accent)_18%,transparent)_0%,transparent_70%)]"
      />
      <Image
        alt="Open Source Software Club emblem"
        className="relative size-full object-contain"
        height={256}
        loading="lazy"
        sizes="(max-width: 639px) 1px, (min-width: 1024px) 208px, 192px"
        src="/assets/brand/logo.png"
        width={256}
      />
    </div>
  );
}
