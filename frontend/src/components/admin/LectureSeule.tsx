"use client";

import { useSession } from "next-auth/react";
import { AUTH_ENFORCED } from "@/lib/authGate";

/** Vrai pour le profil Admin, qui ne fait que lire. La plupart des écrans
    n'en ont pas besoin : la classe `ro-w` suffit à griser une commande. Ce
    test sert là où griser ne suffit pas – un formulaire ouvert d'emblée, qui
    doit alors se lire comme une fiche, ou un statut qui est aussi un bouton. */
export function useLectureSeule(): boolean {
  const { data: session } = useSession();
  return AUTH_ENFORCED && session?.user?.role === "admin";
}

// Rôle Admin = lecture seule : la classe `admin-ro` posée ici grise et
// désactive tous les éléments marqués `ro-w` (actions d'écriture) des pages.
export default function LectureSeule({ children }: { children: React.ReactNode }) {
  const ro = useLectureSeule();
  return (
    <div className={ro ? "admin-ro" : undefined}>
      {ro && <style>{`.admin-ro .ro-w{opacity:.38 !important;pointer-events:none !important;cursor:not-allowed !important;user-select:none}`}</style>}
      {children}
    </div>
  );
}
