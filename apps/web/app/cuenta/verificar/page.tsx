import type { Metadata } from "next";
import { AccountHoldScreen } from "../../../components/AccountHold";

export const metadata: Metadata = {
  title: "Verifica tu cuenta | UZEED",
  robots: { index: false, follow: false },
};

/** Destino del correo "Verifica tu cuenta" (cuenta retenida por riesgo). */
export default function VerifyAccountPage() {
  return <AccountHoldScreen />;
}
