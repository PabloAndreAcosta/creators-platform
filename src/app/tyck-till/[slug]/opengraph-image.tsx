import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { USHA_MARK_PNG } from "@/app/og-logo";
import { loadPollBySlug } from "@/lib/polls/data";

export const alt = "Usha";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Delningskortet för en omröstning: frågan i stort. Det är den som ska locka
 * till ett klick i en WhatsApp-grupp, inte Ushas allmänna slogan.
 */
export default async function PollOgImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Svenska: Facebooks och WhatsApps hämtare skickar inget språk och skulle
  // annars få engelska runt en fråga som är skriven på svenska.
  const t = await getTranslations({ locale: "sv", namespace: "polls" });
  const poll = await loadPollBySlug(slug, null);
  const question = poll?.question ?? t("badge");
  const options = poll?.tally.options.slice(0, 4).map((o) => o.label) ?? [];

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "72px",
          background: "#0a0a0b",
          color: "#fafaf9",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 36 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={USHA_MARK_PNG} alt="" width={92} height={64} />
          <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: "#d4a853" }}>{t("ogKicker")}</div>
        </div>
        <div
          style={{
            display: "flex",
            fontSize: question.length > 60 ? 56 : 68,
            fontWeight: 800,
            lineHeight: 1.1,
            maxWidth: 1050,
          }}
        >
          {question}
        </div>
        {options.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 40 }}>
            {options.map((label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  fontSize: 30,
                  padding: "12px 24px",
                  borderRadius: 16,
                  border: "2px solid #3a3a3c",
                }}
              >
                {label}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "flex", fontSize: 28, color: "#8b8b8b", marginTop: 40 }}>{t("ogFooter")}</div>
      </div>
    ),
    { ...size }
  );
}
