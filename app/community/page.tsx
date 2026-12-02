import type { Metadata } from "next";
import { BookOpen, MessagesSquare, ShieldCheck } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/section-header";

export const metadata: Metadata = {
  title: "Community",
  description: "Learn how the OSS Club is building a welcoming space for open collaboration.",
};

const principles = [
  { icon: BookOpen, title: "Share knowledge", text: "Ask questions, explain what you have learned and help make technical work easier to enter." },
  { icon: MessagesSquare, title: "Collaborate in public", text: "Keep project conversations connected to the work and useful to future contributors." },
  { icon: ShieldCheck, title: "Make room for everyone", text: "Respectful participation and clear moderation are part of a healthy community." },
];

export default function CommunityPage() {
  return (
    <PageShell
      description="Open source works best when people can learn, collaborate and feel welcome."
      eyebrow="Community"
      title="Community"
    >
      <div className="mt-10 space-y-10">
        <EmptyState
          actionHref="/projects"
          actionLabel="Explore projects"
          description="Public discussion spaces will open when the platform is ready to support community guidelines, reporting and moderation. Until then, you can explore projects and their contribution workflows."
          icon={MessagesSquare}
          title="Community discussions are being prepared"
        />

        <section aria-labelledby="community-principles-heading">
          <SectionHeader
            eyebrow="Values"
            id="community-principles-heading"
            title="The community we are building"
          />
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {principles.map(({ icon: Icon, title, text }) => (
              <Card className="bg-background" key={title}>
                <Icon aria-hidden="true" className="size-5 text-accent-fg" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </PageShell>
  );
}
