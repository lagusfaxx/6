// Chequeo de salud para Coolify: responde apenas el servidor de Next está
// arriba, sin pedir nada a la API ni a la base (así un deploy nuevo no se
// marca sano antes de tiempo ni falla por culpa de otro servicio).
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
