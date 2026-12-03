import { Suspense } from "react";
import StoreClient from "./StoreClient";

export default async function StorePage(props: { params: Promise<{ username: string }> }) {
  const params = await props.params;
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-white/60">Cargando tienda...</div>}>
      <StoreClient username={params.username} />
    </Suspense>
  );
}
