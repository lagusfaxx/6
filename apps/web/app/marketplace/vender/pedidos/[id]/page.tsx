import { Suspense } from "react";
import SellerOrderClient from "./SellerOrderClient";

export default async function SellerOrderPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-white/60">Cargando pedido...</div>}>
      <SellerOrderClient orderId={params.id} />
    </Suspense>
  );
}
