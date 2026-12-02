import { CITY_LANDINGS } from "./cities";

/** Datos de /ads/plans (API): planes, comunas, audiencia y normas del banner. */
export type AdEstimate = { views: number; clicksLow: number; clicksHigh: number; days: number };

export type AdPlanInfo = {
  code: "LISTADOS" | "FICHAS" | "HOME" | "COMUNA" | "TODO";
  name: string;
  description: string;
  slots: string[];
  unit: "semana" | "mes";
  priceClp: number;
  maxUnits: number;
  maxConcurrent: number;
  needsZone: boolean;
  freeSlots: number | null;
  estimate: AdEstimate | null;
};

export type AdComunaInfo = {
  slug: string;
  name: string;
  views: number;
  priceClp: number;
  taken: boolean;
  estimate: AdEstimate;
};

export type AdPlansData = {
  plans: AdPlanInfo[];
  comunas: AdComunaInfo[];
  audience: { listados: number; fichas: number; home: number; personas: number; contactos: number; movilPct: number; updatedAt: string };
  ctrRange: { low: number; high: number };
  rules: { minWidth: number; minHeight: number; ratio: string; recommended: string; maxMb: number; formats: string[] };
};

const NAME_BY_SLUG = new Map(CITY_LANDINGS.map((c) => [c.slug, c.name]));

/** Deja sólo comunas con landing propia y les pone el nombre. */
export function withComunaNames(data: Omit<AdPlansData, "comunas"> & { comunas: Omit<AdComunaInfo, "name">[] }): AdPlansData {
  return {
    ...data,
    comunas: data.comunas
      .filter((c) => NAME_BY_SLUG.has(c.slug))
      .map((c) => ({ ...c, name: NAME_BY_SLUG.get(c.slug)! })),
  };
}

export const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
export const num = (n: number) => Math.round(n).toLocaleString("es-CL");

export const unitLabel = (unit: "semana" | "mes", n = 1) =>
  unit === "semana" ? (n === 1 ? "semana" : "semanas") : n === 1 ? "mes" : "meses";

/** Dónde sale el banner de cada plan, en palabras. */
export const PLAN_WHERE: Record<AdPlanInfo["code"], string> = {
  COMUNA: "Listados de la comuna que elijas",
  HOME: "Página de inicio",
  LISTADOS: "Todos los listados de Chile",
  FICHAS: "Fichas de perfil",
  TODO: "Inicio, listados y fichas",
};

/** Normas que se muestran en la landing y en el formulario. */
export const AD_RULES = [
  "Sin desnudos ni contenido sexual explícito: el banner sale en páginas que ve cualquier visitante.",
  "Nada que muestre o sugiera a menores de edad.",
  "Sin drogas, armas, apuestas ilegales, estafas ni promesas engañosas.",
  "El banner debe mostrar tu marca o negocio y llevar a un sitio que funcione y corresponda a lo anunciado.",
  "Texto legible en el teléfono: pocas palabras y letra grande.",
  "No imitar botones ni avisos de UZEED (por ejemplo, falsos \"mensajes nuevos\").",
  "El equipo de UZEED revisa cada banner antes de publicarlo y puede rechazar los que no cumplan.",
];
