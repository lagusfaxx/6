import { Suspense } from "react";
import ProductClient from "./ProductClient";

export default async function MarketProductPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-white/60">Cargando artículo...</div>}>
      <ProductClient productId={params.id} />
    </Suspense>
  );
}
