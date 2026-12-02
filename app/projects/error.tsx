"use client";

import { RouteErrorView } from "@/components/layout/route-error-view";

export default function ProjectsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorView
      backHref="/"
      backLabel="Return home"
      description="We could not load the project directory right now."
      error={error}
      reset={reset}
      title="Unable to load projects"
    />
  );
}
