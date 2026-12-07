import type { Metadata } from "next";
import { privatePage } from "@/lib/seo/metadata";

// Sidan visar en pågående BankID-legitimering och hör inte hemma i ett
// sökresultat. Klientkomponenten kan inte exportera metadata själv.
export const metadata: Metadata = {
  ...privatePage(),
  alternates: { canonical: "/legitimera" },
};

export default function LegitimeraLayout({ children }: { children: React.ReactNode }) {
  return children;
}
