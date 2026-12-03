import { Suspense } from "react";
import PurchaseDetailClient from "./PurchaseDetailClient";

export default async function PurchaseDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-white/60">Cargando pedido...</div>}>
      <PurchaseDetailClient orderId={params.id} />
    </Suspense>
  );
}
