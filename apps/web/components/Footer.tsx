"use client";

import Link from "next/link";
import Image from "next/image";

const footerLinks = {
  "Explorar": [
    { label: "Escorts Premium", href: "/escorts" },
    { label: "Masajistas Eróticas", href: "/masajistas" },
    { label: "Escorts Hombres", href: "/hombres" },
    { label: "Escorts Trans Chile", href: "/escorts?profileTags=trans" },
    { label: "Moteles", href: "/moteles" },
    { label: "Café con piernas", href: "/cafe-con-piernas" },
    { label: "Sex Shop Online", href: "/sexshop" },
    { label: "Creadoras de contenido", href: "/contenido" },
  ],
  /* Landings de UZEED Hot: enlazadas desde todo el sitio para que Google
     las tome como páginas importantes. */
  "Porno chileno": [
    { label: "Porno chileno", href: "/porno-chileno" },
    { label: "Porno casero chileno", href: "/porno-casero-chileno" },
    { label: "Chilenas culiando", href: "/chilenas-culiando" },
    { label: "XXX Chile", href: "/xxx-chile" },
    { label: "Packs Chile", href: "/packs-chile" },
    { label: "Videos porno gratis", href: "/videos" },
    { label: "Fotos porno", href: "/fotos" },
  ],
  "Ciudades": [
    { label: "Escort Santiago", href: "/escorts/santiago" },
    { label: "Escorts en Viña del Mar", href: "/escorts/vina-del-mar" },
    { label: "Escorts en Valparaíso", href: "/escorts/valparaiso" },
    { label: "Escorts en Concepción", href: "/escorts/concepcion" },
    { label: "Escorts en Antofagasta", href: "/escorts/antofagasta" },
    { label: "Escorts en Temuco", href: "/escorts/temuco" },
    { label: "Moteles en Santiago", href: "/moteles/santiago" },
    { label: "Moteles en Providencia", href: "/moteles/providencia" },
    { label: "Moteles en Viña del Mar", href: "/moteles/vina-del-mar" },
  ],
  "Trabaja con UZEED": [
    { label: "Publica tu perfil gratis", href: "/creadoras" },
    { label: "Trabajar de escort en Chile", href: "/trabajar-de-escort" },
    { label: "Vender contenido +18", href: "/vender-contenido" },
    { label: "Publicar anuncio de escort", href: "/publicar-anuncio-escort" },
    { label: "Publicar mi motel", href: "/publicar-motel" },
    { label: "Reservas online para moteles", href: "/reservas-online-motel" },
    { label: "Publicidad en UZEED", href: "/publicidad" },
  ],
  "Cuenta": [
    { label: "Iniciar sesión", href: "/login" },
    { label: "Registro cliente", href: "/register?type=CLIENT" },
    { label: "Registro profesional", href: "/register?type=PROFESSIONAL" },
    { label: "Registro comercio", href: "/register?type=ESTABLISHMENT" },
    { label: "Mi cuenta", href: "/cuenta" },
  ],
  "Legal": [
    { label: "Términos y condiciones", href: "/terminos" },
    { label: "Política de privacidad", href: "/privacidad" },
    { label: "Contacto", href: "/contacto" },
  ],
};

export default function Footer() {
  return (
    <footer className="border-t border-white/[0.06] bg-black/30 pb-20 md:pb-0">
      {/* Desktop: full footer */}
      <div className="mx-auto hidden max-w-6xl px-6 py-12 md:block">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-3 lg:grid-cols-6">
          {Object.entries(footerLinks).map(([title, links]) => (
            <div key={title}>
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-white/50">{title}</h3>
              <ul className="space-y-2">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-white/40 transition hover:text-white/70"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-white/[0.06] pt-8 md:flex-row">
          <div className="flex items-center gap-3">
            <Image src="/brand/isotipo-new.png" alt="UZEED" width={40} height={40} className="h-10 w-10 object-contain" loading="lazy" />
            <div>
              <div className="text-lg font-semibold text-white/80">Uzeed</div>
              <div className="text-[11px] text-white/30">Plataforma #1 de experiencias en Chile</div>
            </div>
          </div>

          <div className="text-xs text-white/25">
            &copy; {new Date().getFullYear()} UZEED. Todos los derechos reservados. Solo mayores de 18 años.
          </div>
        </div>
      </div>

      {/* Mobile: compact footer */}
      <div className="px-4 py-6 md:hidden">
        <div className="grid grid-cols-2 gap-4">
          {Object.entries(footerLinks).map(([title, links]) => (
            <div key={title}>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/40">{title}</h3>
              <ul className="space-y-1.5">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className="text-xs text-white/35 transition hover:text-white/60">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 border-t border-white/[0.06] pt-4">
          <Image src="/brand/isotipo-new.png" alt="UZEED" width={24} height={24} className="h-6 w-6 object-contain" loading="lazy" />
          <span className="text-[10px] text-white/25">
            &copy; {new Date().getFullYear()} UZEED. Solo mayores de 18.
          </span>
        </div>
      </div>

      <div className="w-full border-t border-white/5 mt-10 py-6 text-center">
        <p className="text-[10px] text-gray-700 tracking-widest uppercase leading-relaxed px-4 max-w-6xl mx-auto">
          UZEED es la plataforma líder de escorts y acompañantes verificadas en Chile. Perfiles con fotos reales y contacto directo en Santiago, Viña del Mar, Concepción y todo el país. Masajistas eróticas, moteles y sex shops. Solo mayores de 18 años.
        </p>
      </div>
    </footer>
  );
}
