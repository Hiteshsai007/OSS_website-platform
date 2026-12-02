"use client";

import { RouteErrorView } from "@/components/layout/route-error-view";

export default function ProjectDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorView
      backHref="/projects"
      backLabel="Back to projects"
      description="We could not load this project's details right now."
      error={error}
      reset={reset}
      title="Unable to load project"
    />
  );
}
