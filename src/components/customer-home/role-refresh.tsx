"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useRole, type UserRole } from "@/components/mobile/role-context";

/**
 * Startsidan väljs på servern efter kontots roll. Byts rollen i en annan flik
 * hinner menyn före sidan: då hämtas sidan om, så att de två alltid hör ihop.
 */
export function RoleRefresh({ rendered }: { rendered: UserRole }) {
  const router = useRouter();
  const { role } = useRole();
  useEffect(() => {
    if (role !== rendered) router.refresh();
  }, [role, rendered, router]);
  return null;
}
