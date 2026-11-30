import { PageShell } from "@/components/layout/page-shell";

export const instant = false;

export default async function EventDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PageShell title={slug} description="Event details will be loaded from the platform database." />;
}
