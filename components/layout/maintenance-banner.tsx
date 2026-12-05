import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, Info } from "lucide-react";
import { getPublicPlatformSettings } from "@/lib/platform-settings";

export async function MaintenanceBanner() {
  await connection();
  const { maintenanceNotice } = await getPublicPlatformSettings();

  if (!maintenanceNotice.enabled || !maintenanceNotice.message) {
    return null;
  }

  const isWarning = maintenanceNotice.severity === "warning";
  const isExternalLink =
    maintenanceNotice.link_url !== null &&
    maintenanceNotice.link_url.startsWith("https://");

  return (
    <div
      className={
        isWarning
          ? "border-b border-warning/40 bg-warning/15 text-foreground"
          : "border-b border-accent-fg/30 bg-accent/10 text-foreground"
      }
      role="status"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-xs sm:px-6 sm:text-sm">
        {isWarning ? (
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-warning" />
        ) : (
          <Info aria-hidden="true" className="size-4 shrink-0 text-accent-fg" />
        )}
        <span className="font-medium">{maintenanceNotice.message}</span>
        {maintenanceNotice.link_url ? (
          isExternalLink ? (
            <a
              className="font-semibold text-accent-fg underline underline-offset-2 hover:text-foreground"
              href={maintenanceNotice.link_url}
              rel="noopener noreferrer"
              target="_blank"
            >
              Details
            </a>
          ) : (
            <Link
              className="font-semibold text-accent-fg underline underline-offset-2 hover:text-foreground"
              href={maintenanceNotice.link_url}
            >
              Details
            </Link>
          )
        ) : null}
      </div>
    </div>
  );
}
