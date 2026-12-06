import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { SiteNav } from "@/components/landing/site-nav";
import { Footer } from "@/components/landing/footer";
import { PollCard } from "@/components/polls/poll-card";
import { createClient } from "@/lib/supabase/server";
import { isAdminById } from "@/lib/admin/check";
import { loadPollBySlug } from "@/lib/polls/data";
import { pollPath } from "@/lib/polls/polls";
import { indexablePage } from "@/lib/seo/metadata";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

/**
 * En omröstnings egen sida — länken som delas i Facebook och WhatsApp.
 * Delningskortet bär frågan (metadata här, bilden i opengraph-image.tsx).
 * Utkast syns bara för admin, med en markering om att ingen annan ser det.
 */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  const t = await getTranslations("polls");
  const poll = await loadPollBySlug(slug, null);
  if (!poll) return { title: t("notFoundTitle"), robots: { index: false } };
  const description = poll.description?.slice(0, 200) || t("metaDescription");
  return {
    title: `${poll.question} – ${t("badge")}`,
    description,
    ...(await indexablePage(pollPath(poll.slug), {
      // Bilden kommer från opengraph-image.tsx i samma rutt.
      ogImageFromFile: true,
      og: {
        title: poll.question,
        description,
        type: "website",
        siteName: "Usha Platform",
      },
    })),
  };
}

export default async function PollPage(props: Props) {
  const { slug } = await props.params;
  const t = await getTranslations("polls");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isAdmin = user ? await isAdminById(user.id) : false;
  const poll = await loadPollBySlug(slug, user?.id ?? null, { includeDraft: isAdmin });
  if (!poll) notFound();

  return (
    <div className="min-h-screen bg-[var(--usha-black)]">
      <SiteNav />
      <main className="mx-auto max-w-2xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
        <Link
          href="/tyck-till"
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-[var(--usha-muted)] transition hover:text-[var(--usha-white)]"
        >
          <ArrowLeft size={15} />
          {t("backToTyckTill")}
        </Link>
        {poll.status === "draft" && (
          <p className="mb-4 rounded-xl border border-[var(--usha-border)] px-4 py-3 text-sm text-[var(--usha-muted)]">
            {t("draftNotice")}
          </p>
        )}
        <PollCard poll={poll} viewerId={user?.id ?? null} backPath={pollPath(poll.slug)} />
        <p className="mt-6 text-center text-sm text-[var(--usha-muted)]">{t("whyVote")}</p>
      </main>
      <Footer />
    </div>
  );
}
