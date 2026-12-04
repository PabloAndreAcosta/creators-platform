import { createElement } from "react";
import { getResend, getFromEmail } from "./resend";
import { renderEmailToHtml } from "./render";
import { buildBookingIcs } from "./ics";
import { titleWithTheme } from "@/lib/listings/theme";
import BookingReminder, { getBookingReminderSubject } from "@/components/emails/BookingReminder";
import { getEmailIntl } from "./i18n";
import { resolveRecipientLocale } from "@/lib/i18n/recipient";

interface SendBookingReminderParams {
  to: string;
  customerName: string;
  serviceName: string;
  scheduledAt: Date;
  creatorName: string;
  location?: string;
  bookingId?: string;
  durationMinutes?: number;
  variant?: "day" | "soon";
  /** Recipient's account when they have one; guests resolve by address. */
  customerId?: string | null;
  /**
   * "Checka in nu": sökväg till biljetten med ?checkin=1. Bara när
   * självincheckningen är öppen när mejlet går (lib/bookings/soon-reminder.ts).
   */
  checkinPath?: string;
  /** Kvällens tema (lib/listings/theme.ts), när kvällen har ett. */
  theme?: string | null;
}

export async function sendBookingReminderEmail({
  to,
  customerName,
  serviceName,
  scheduledAt,
  creatorName,
  location,
  bookingId,
  durationMinutes,
  variant = "day",
  customerId,
  checkinPath,
  theme,
}: SendBookingReminderParams): Promise<void> {
  try {
    const resend = getResend();
    const { t, locale } = await getEmailIntl(await resolveRecipientLocale({ userId: customerId, email: to }));
    const html = await renderEmailToHtml(
      createElement(BookingReminder, { customerName, serviceName, scheduledAt, creatorName, location, variant, checkinPath, theme, t, locale })
    );

    const ics = buildBookingIcs({
      uid: `${bookingId ?? scheduledAt.getTime()}@usha.se`,
      title: titleWithTheme(serviceName, theme),
      startsAt: scheduledAt,
      durationMinutes,
      location,
      // Temat först i posten, i mottagarens språk (samma rad som i mejlet).
      description: [
        theme?.trim() ? t("labelTheme", { value: theme.trim() }) : null,
        t("reminderIcsDescription", { creator: creatorName }),
      ]
        .filter(Boolean)
        .join("\n\n"),
    });

    const { error } = await resend.emails.send({
      from: getFromEmail(),
      to,
      subject: getBookingReminderSubject(t, serviceName, variant, !!checkinPath),
      html,
      attachments: [{ filename: "usha-bokning.ics", content: Buffer.from(ics) }],
    });

    if (error) {
      console.error("Failed to send booking reminder email:", error);
    } else {
      console.log(`Booking reminder email sent to ${to}`);
    }
  } catch (e) {
    console.error("Email send error (booking reminder):", e);
  }
}
