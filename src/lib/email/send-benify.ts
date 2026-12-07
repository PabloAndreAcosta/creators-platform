import { createElement } from "react";
import { getResend, getFromEmail } from "./resend";
import { renderEmailToHtml } from "./render";
import { getEmailIntl } from "./i18n";
import { SUPPORT_EMAIL } from "./send-withdrawal";
import { BenifyPassEmail, benifyPassText, getBenifyPassSubject } from "@/components/emails/BenifyPass";
import type { BenifyPassMail } from "@/lib/benify/issue";

/**
 * Bekräftelsen till köparen när ett Benify-kort utfärdas. Returnerar true när
 * Resend tog emot mejlet.
 */
export async function sendBenifyPassEmail(m: BenifyPassMail): Promise<boolean> {
  try {
    const { t, locale } = await getEmailIntl(m.locale);
    const appUrl = new URL(m.ticketUrl).origin;
    const props = { ...m, formUrl: `${appUrl}/angerblankett`, t, locale };
    const html = await renderEmailToHtml(createElement(BenifyPassEmail, props));
    const { error } = await getResend().emails.send({
      from: getFromEmail(),
      to: m.to,
      replyTo: SUPPORT_EMAIL,
      subject: getBenifyPassSubject(t),
      html,
      text: benifyPassText(props),
    });
    if (error) {
      console.error("Benify-bekräftelsen gick inte iväg:", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Benify-bekräftelsen gick inte iväg:", e);
    return false;
  }
}
