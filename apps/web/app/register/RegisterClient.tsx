"use client";

import type React from "react";
import { TrialText, TrialCapNote } from "../../lib/billingPublic";
import { useEffect, useMemo, useState, useRef } from "react";
import { shrinkImage } from "../../lib/shrinkImage";
import { useSearchParams } from "next/navigation";
import AuthForm, { type RegisterFormData } from "../../components/AuthForm";
import ProfessionalRegisterForm from "../../components/ProfessionalRegisterForm";
import TermsModal from "../../components/TermsModal";
import EmailVerification from "../../components/EmailVerification";
import Link from "next/link";
import { apiFetch, apiUpload, getApiBase, friendlyErrorMessage, safeRedirect } from "../../lib/api";
import UploadProgress from "../../components/UploadProgress";
import { trackRegister } from "../../lib/registerFunnel";
import {
  VenetianMask,
  Building2,
  ShoppingBag,
  User,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Gift,
  ShieldCheck,
  Lock,
  Heart,
  Check,
} from "lucide-react";



type ProfileType = "CLIENT" | "PROFESSIONAL" | "ESTABLISHMENT" | "SHOP";

type OptionConfig = {
  key: ProfileType;
  title: string;
  description: string;
  icon: any;
  accent: string;
  iconGradient: string;
  ringColor: string;
  badge?: { text: React.ReactNode; tone: "promo" };
};

const consumerOption: OptionConfig = {
  key: "CLIENT",
  title: "Cliente",
  description: "Busca perfiles, guarda favoritos y coordina por chat.",
  icon: User,
  accent: "from-sky-500/15 via-blue-500/10 to-cyan-500/10",
  iconGradient: "from-sky-400 to-blue-500",
  ringColor: "ring-sky-400/50 border-sky-400/40",
};

const businessOptions: OptionConfig[] = [
  {
    key: "PROFESSIONAL",
    title: "Acompañante",
    description: "Publica tu perfil con fotos, tarifas y recibe clientes por chat.",
    icon: VenetianMask,
    accent: "from-fuchsia-500/15 via-pink-500/10 to-rose-500/10",
    iconGradient: "from-fuchsia-400 to-pink-500",
    ringColor: "ring-fuchsia-400/50 border-fuchsia-400/40",
    badge: { text: <TrialText />, tone: "promo" },
  },
  {
    key: "ESTABLISHMENT",
    title: "Motel / Hotel",
    description: "Administra habitaciones, promociones y reservas.",
    icon: Building2,
    accent: "from-violet-500/15 via-purple-500/10 to-indigo-500/10",
    iconGradient: "from-violet-400 to-purple-500",
    ringColor: "ring-violet-400/50 border-violet-400/40",
  },
  {
    key: "SHOP",
    title: "Tienda",
    description: "Comercios que venden artículos tipo sex shop.",
    icon: ShoppingBag,
    accent: "from-amber-500/15 via-orange-500/10 to-yellow-500/10",
    iconGradient: "from-amber-400 to-orange-500",
    ringColor: "ring-amber-400/50 border-amber-400/40",
  },
];

export default function RegisterClient() {
  const searchParams = useSearchParams();
  const googleMode = searchParams.get("google") === "1";
  const googleInitialType = (searchParams.get("type") || "").toUpperCase() as ProfileType;
  const isGoogleFlow =
    googleMode &&
    (googleInitialType === "PROFESSIONAL" || googleInitialType === "CLIENT");

  const [step, setStep] = useState<
    "choose" | "form" | "verify"
  >(isGoogleFlow ? "form" : "choose");
  /* ?type= deja el tipo de cuenta ya marcado: las landings para moteles y
     tiendas llegan con ?type=ESTABLISHMENT y no tiene sentido que el dueño
     vuelva a buscar su opción entre cuatro. */
  const linkedType = ["CLIENT", "PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(googleInitialType)
    ? googleInitialType
    : null;
  const [profileType, setProfileType] = useState<ProfileType | null>(
    isGoogleFlow ? googleInitialType : linkedType,
  );
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [pendingFormData, setPendingFormData] = useState<RegisterFormData | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  /* Mientras se crea la cuenta el botón queda bloqueado: con fotos pesadas
     tardaba y la gente apretaba decenas de veces, mandando varias subidas
     a la vez. */
  const [registering, setRegistering] = useState(false);
  const creatingRef = useRef(false);
  /** % de subida de las fotos (null = no se está subiendo nada). */
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [galleryFiles, setGalleryFiles] = useState<File[]>([]);
  const [galleryPreviews, setGalleryPreviews] = useState<string[]>([]);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  // Email already verified in this visit. /auth/register only spends the
  // verification once the account is created, so if it rejects the photos the
  // user fixes them and resubmits without asking for a new code.
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [googlePending, setGooglePending] = useState<{
    email: string;
    displayName: string;
    avatarUrl: string | null;
  } | null>(null);
  const [googlePendingLoading, setGooglePendingLoading] = useState(isGoogleFlow);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  function onGoogleClick() {
    trackRegister("reg_type", { flow: "CLIENT", google: true });
    setGoogleLoading(true);
    setRegisterError(null);
    window.location.href = `${getApiBase()}/auth/google/start?next=/`;
  }

  const MIN_PHOTOS = 3;
  const MAX_PHOTOS = 6;

  // Embudo: entrada al registro. El flujo de Google llega directo al
  // formulario, así que ahí también cuenta como tipo elegido.
  useEffect(() => {
    trackRegister("reg_view", { flow: linkedType, google: isGoogleFlow });
    if (isGoogleFlow) trackRegister("reg_type", { flow: googleInitialType, google: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When arriving from the Google chooser (?google=1&type=PROFESSIONAL),
  // pull the pending profile to prefill email + displayName. If the session
  // has no pending signup, bounce to login.
  useEffect(() => {
    if (!isGoogleFlow) return;
    let active = true;
    (async () => {
      try {
        const data = await apiFetch<{
          email: string;
          displayName: string;
          avatarUrl: string | null;
        }>("/auth/google/pending");
        if (!active) return;
        setGooglePending(data);
      } catch {
        if (!active) return;
        window.location.replace("/login");
      } finally {
        if (active) setGooglePendingLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isGoogleFlow]);

  // Revoke blob URLs on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      galleryPreviews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const isBusinessProfile =
    profileType === "PROFESSIONAL" || profileType === "ESTABLISHMENT" || profileType === "SHOP";

  /* Al terminar el registro se entra al estudio, no a una pantalla de "listo"
     con dos botones. Esa pantalla era un desvío: quien tocaba "volver al
     inicio" navegaba el sitio con la ficha a medias y el perfil sin publicar,
     sin nada que se lo recordara. El estudio recibe con la bienvenida y la
     lista de lo que falta, que es donde se resuelve. */
  const goToStudio = () => {
    /* Locales y tiendas arrancan en su propio panel. */
    const target =
      profileType === "ESTABLISHMENT" ? "/dashboard/motel?bienvenida=1"
      : profileType === "SHOP" ? "/dashboard/shop?bienvenida=1"
      : "/dashboard/services?bienvenida=1";
    window.location.replace(target);
  };
  const isProfessional = profileType === "PROFESSIONAL";

  const selected = useMemo<OptionConfig | null>(() => {
    if (profileType === null) return null;
    if (profileType === "CLIENT") return consumerOption;
    return businessOptions.find((o) => o.key === profileType) ?? null;
  }, [profileType]);

  const termsType = isBusinessProfile ? "business" : "client";

  // Professional registrations travel as multipart: the form fields plus the
  // gallery photos in a single request, so the server enforces the 3-photo
  // minimum before the account exists. Used by the email and Google flows.
  function buildProfessionalForm(data: RegisterFormData) {
    const form = new FormData();
    form.append("profileType", "PROFESSIONAL");
    form.append("displayName", data.displayName);
    form.append("phone", data.phone ?? "");
    form.append("gender", data.gender ?? "");
    form.append("address", data.address ?? "");
    form.append("latitude", String(data.latitude ?? ""));
    form.append("longitude", String(data.longitude ?? ""));
    form.append("acceptTerms", String(data.acceptTerms));
    if (data.email) form.append("email", data.email);
    if (data.password) form.append("password", data.password);
    if (data.preferenceGender) form.append("preferenceGender", data.preferenceGender);
    if (data.birthdate) form.append("birthdate", data.birthdate);
    if (data.primaryCategory) form.append("primaryCategory", data.primaryCategory);
    if (data.serviceCategories?.length) form.append("serviceCategories", data.serviceCategories.join(","));
    if (data.city) form.append("city", data.city);
    if (data.bio) form.append("bio", data.bio);
    if (data.referralCode) form.append("referralCode", data.referralCode);
    if (data.autoReplyEnabled && data.autoReplyMessage) {
      form.append("autoReplyEnabled", "true");
      form.append("autoReplyMessage", data.autoReplyMessage);
    }
    if (data.quickReplies) form.append("quickReplies", JSON.stringify(data.quickReplies));
    for (const file of galleryFiles) form.append("gallery", file);
    return form;
  }

  // Google flow (professional): the session already holds a pendingGoogleSignup.
  // We send the form fields AND the gallery photos in a single multipart request
  // to /auth/google/complete, so the server enforces the 3-photo minimum
  // atomically — the account is only created once enough valid photos are
  // accepted, and the Google avatar is never used as a stand-in photo. There is
  // no separate upload step (and therefore no "account created without photos"
  // state) for this flow.
  async function createAccountFromGoogle(data: RegisterFormData) {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setRegistering(true);
    setRegisterError(null);

    trackRegister("reg_submit", { flow: "PROFESSIONAL", google: true });
    if (galleryFiles.length < MIN_PHOTOS) {
      setRegisterError(`Debes subir al menos ${MIN_PHOTOS} fotos para continuar.`);
      trackRegister("reg_fail", { flow: "PROFESSIONAL", google: true, message: "Faltan fotos" });
      creatingRef.current = false;
      setRegistering(false);
      return;
    }

    // The Google session already identifies the email; no password.
    const form = buildProfessionalForm({ ...data, email: "", password: "" });

    try {
      // apiFetch detects the FormData body and skips the JSON Content-Type so
      // the browser sets the multipart boundary; credentials are included so
      // the pending Google session cookie travels with the request.
      setUploadPct(0);
      await apiUpload("/auth/google/complete", form, setUploadPct);
    } catch (err: any) {
      const msg =
        err?.body?.message ||
        friendlyErrorMessage(err) ||
        "No pudimos crear tu cuenta. Intenta de nuevo.";
      setRegisterError(msg);
      trackRegister("reg_fail", { flow: "PROFESSIONAL", google: true, message: msg });
      creatingRef.current = false;
      setRegistering(false);
      setUploadPct(null);
      return;
    }

    trackRegister("reg_done", { flow: "PROFESSIONAL", google: true });
    // Se queda bloqueado: viene el cambio de página.
    goToStudio();
  }

  // After email verified, create the account. Professionals send their photos
  // in the same request: the account only exists once the gallery is valid.
  async function createAccountAfterVerification(data: RegisterFormData | null = pendingFormData) {
    if (!data || creatingRef.current) return;
    creatingRef.current = true;
    setVerifiedEmail(data.email.trim().toLowerCase());
    setRegistering(true);
    setRegisterError(null);

    if (isProfessional && galleryFiles.length < MIN_PHOTOS) {
      setRegisterError(`Debes subir al menos ${MIN_PHOTOS} fotos para continuar.`);
      trackRegister("reg_fail", { flow: profileType, message: "Faltan fotos" });
      setStep("form");
      creatingRef.current = false;
      setRegistering(false);
      return;
    }

    try {
      if (isProfessional) {
        setUploadPct(0);
        await apiUpload("/auth/register", buildProfessionalForm(data), setUploadPct);
      } else {
        await apiFetch("/auth/register", { method: "POST", body: JSON.stringify(data) });
      }
      // Register auto-creates the session, no separate login needed.
    } catch (err: any) {
      // Expired code or a changed phone: the next submit verifies again.
      if (err?.body?.error === "EMAIL_NOT_VERIFIED") setVerifiedEmail(null);
      const msg =
        err?.body?.message || friendlyErrorMessage(err) || "Error al crear la cuenta.";
      setRegisterError(msg);
      trackRegister("reg_fail", { flow: profileType, message: msg });
      setStep("form");
      creatingRef.current = false;
      setRegistering(false);
      setUploadPct(null);
      return;
    }

    trackRegister("reg_done", { flow: profileType });
    // Se queda bloqueado: viene el cambio de página.
    if (isBusinessProfile) {
      goToStudio();
    } else {
      // Un cliente que llegó desde otra página (p. ej. crear publicidad)
      // vuelve a ella; safeRedirect sólo acepta rutas del propio sitio.
      window.location.replace(safeRedirect(searchParams.get("next"), "/"));
    }
  }

  // Form submitted: verify the email first, unless it was already verified in
  // this visit (e.g. the server rejected the photos and the user fixed them).
  function submitForm(data: RegisterFormData) {
    setPendingFormData(data);
    setRegisteredEmail(data.email);
    setRegisterError(null);
    trackRegister("reg_submit", { flow: data.profileType });
    if (verifiedEmail && verifiedEmail === data.email.trim().toLowerCase()) {
      createAccountAfterVerification(data);
    } else {
      trackRegister("reg_verify", { flow: data.profileType });
      setStep("verify");
    }
  }

  async function handleGalleryAdd(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    const remaining = MAX_PHOTOS - galleryFiles.length;
    const picked = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, remaining);
    setProcessingPhotos(true);
    try {
      // Achicadas y en memoria: suben rápido y no se "pierden" en Android.
      const ready = (await Promise.all(picked.map((f) => shrinkImage(f)))).filter(
        (f): f is File => Boolean(f && f.size <= 10 * 1024 * 1024),
      );
      if (ready.length) {
        setGalleryFiles((prev) => [...prev, ...ready].slice(0, MAX_PHOTOS));
        setGalleryPreviews((prev) => [...prev, ...ready.map((f) => URL.createObjectURL(f))].slice(0, MAX_PHOTOS));
      }
    } finally {
      setProcessingPhotos(false);
    }
  }

  function removeGalleryItem(idx: number) {
    URL.revokeObjectURL(galleryPreviews[idx]);
    setGalleryFiles((prev) => prev.filter((_, i) => i !== idx));
    setGalleryPreviews((prev) => prev.filter((_, i) => i !== idx));
  }

  // Google signup: loading the pending profile before rendering the form
  if (isGoogleFlow && googlePendingLoading) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4">
        <div className="flex items-center gap-3 text-white/60">
          <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          Verificando tu cuenta de Google...
        </div>
      </div>
    );
  }

  // Email verification screen
  if (step === "verify") {
    return (
      <>
      <UploadProgress pct={uploadPct} />
      <EmailVerification
        email={registeredEmail}
        phone={pendingFormData?.phone}
        name={pendingFormData?.displayName}
        onVerified={() => {
          trackRegister("reg_verified", { flow: profileType });
          return createAccountAfterVerification();
        }}
        onBack={() => setStep("form")}
        funnelFlow={profileType ?? undefined}
      />
      </>
    );
  }

  const stepIndex = step === "choose" ? 0 : step === "form" ? 1 : 1;
  /* Formulario de profesionales: tiene sus propios pasos y título, así que
     la cabecera grande sobra, y en el teléfono va sin la tarjeta envolvente
     (se veía como un bloque angosto dentro de otro). */
  const isProForm = step === "form" && isProfessional;

  return (
    <>
    <UploadProgress pct={uploadPct} />
    {/* En el teléfono todo va a pantalla completa (sin tarjeta envolvente: se
       veía como un bloque angosto dentro de otro). En PC, dos columnas: a la
       izquierda por qué registrarse, a la derecha el formulario. */}
    <div className="flex min-h-0 items-start justify-center py-0 sm:min-h-[80vh] sm:items-center sm:px-4 sm:py-10">
      {/* Fondo en PC: la foto de la marca, oscurecida para que se lea todo. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 hidden lg:block">
        <img src="/brand/age-gate-bg.webp" alt="" className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070816]/80 via-[#070816]/60 to-[#070816]/85" />
      </div>
      <div className="relative z-10 w-full max-w-xl">
        <div className="w-full">
        {isProForm && (
          <div className="mb-5 flex items-center justify-between gap-3 sm:mb-6 lg:hidden">
            <div className="flex items-center gap-2.5">
              <img src="/brand/isotipo-new.png" alt="UZEED" className="h-9 w-9 rounded-xl" />
              <div className="leading-tight">
                <p className="text-sm font-bold text-white">Registro profesional</p>
                <p className="text-[11px] text-white/45">Toma unos 3 minutos</p>
              </div>
            </div>
            <span className="flex items-center gap-1 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-semibold text-fuchsia-100">
              <Sparkles className="h-3 w-3 text-amber-300" />
              <TrialText />
            </span>
          </div>
        )}

        {/* Hero header */}
        <div className={`mb-6 flex flex-col items-center sm:mb-8 ${isProForm ? "hidden lg:flex" : ""}`}>
          <div className="relative">
            <div className="absolute inset-0 rounded-full bg-gradient-to-br from-fuchsia-500/40 to-violet-500/40 blur-3xl scale-150 animate-pulse" />
            <div className="relative rounded-3xl bg-gradient-to-br from-fuchsia-500/20 to-violet-500/20 p-[2px] shadow-2xl">
              <img
                src="/brand/isotipo-new.png"
                alt="UZEED"
                className="w-20 h-20 rounded-[22px]"
              />
            </div>
          </div>
          <h1 className="mt-6 text-[2rem] md:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-white via-fuchsia-200 to-violet-200 bg-clip-text text-transparent">
            Crear cuenta
          </h1>
          <p className="mt-2 text-sm text-white/55 text-center max-w-sm leading-relaxed">
            {step === "choose"
              ? "Elige el tipo de cuenta que mejor se ajuste a ti. Es rápido y gratis."
              : `Registrándote como ${selected?.title ?? profileType}`}
          </p>

          {/* Progress dots */}
          <div className="mt-5 flex items-center gap-2">
              {["Tipo", "Datos", "Listo"].map((label, i) => {
                const active = i <= stepIndex;
                const current = i === stepIndex;
                return (
                  <div key={label} className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-1.5 rounded-full transition-all duration-300 ${
                          current
                            ? "w-8 bg-gradient-to-r from-fuchsia-400 to-violet-400"
                            : active
                              ? "w-4 bg-white/50"
                              : "w-4 bg-white/10"
                        }`}
                      />
                      <span
                        className={`text-[10px] uppercase tracking-wider font-semibold transition-colors ${
                          current ? "text-white/80" : active ? "text-white/40" : "text-white/20"
                        }`}
                      >
                        {label}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Card */}
        <div className="relative sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-white/10 sm:bg-gradient-to-b sm:from-white/[0.07] sm:to-white/[0.03] sm:shadow-[0_30px_80px_rgba(0,0,0,0.5)] sm:backdrop-blur-2xl">
          {/* Top glow line */}
          <div className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400/60 to-transparent hidden sm:block`} />
          {/* Ambient corner glows */}
          <div className={`pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-fuchsia-500/10 blur-3xl hidden sm:block`} />
          <div className={`pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-violet-500/10 blur-3xl hidden sm:block`} />

          {step === "choose" ? (
            <div className="relative p-0 sm:p-8">
              {/* Consumer section */}
              <div className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <span className="h-px flex-1 bg-white/5" />
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/40 font-semibold">
                    Consumidor
                  </p>
                  <span className="h-px flex-1 bg-white/5" />
                </div>
                <OptionCard
                  option={consumerOption}
                  selected={profileType === consumerOption.key}
                  onSelect={() => setProfileType(consumerOption.key)}
                />
              </div>

              {/* Business section */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="h-px flex-1 bg-white/5" />
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/40 font-semibold">
                    Profesional / Comercio
                  </p>
                  <span className="h-px flex-1 bg-white/5" />
                </div>
                <div className="grid gap-3">
                  {businessOptions.map((opt) => (
                    <OptionCard
                      key={opt.key}
                      option={opt}
                      selected={profileType === opt.key}
                      onSelect={() => setProfileType(opt.key)}
                    />
                  ))}
                </div>
              </div>

              {/* Promo banner visible when professional selected */}
              {profileType === "PROFESSIONAL" && (
                <div className="mt-5 relative overflow-hidden rounded-2xl border border-fuchsia-400/30 bg-gradient-to-r from-fuchsia-600/20 via-violet-600/20 to-pink-600/20 p-4">
                  <div className="absolute top-0 right-0 h-20 w-20 rounded-full bg-fuchsia-500/20 blur-2xl" />
                  <div className="relative flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500/40 to-violet-500/40 border border-fuchsia-400/30 shadow-lg shadow-fuchsia-500/20">
                      <Gift className="h-5 w-5 text-fuchsia-200" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                        <span className="text-sm font-bold text-white"><TrialText /></span>
                      </div>
                      <p className="mt-0.5 text-xs text-white/65 leading-relaxed">
                        Sin tarjeta de crédito. Empieza a recibir clientes hoy.<TrialCapNote />
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Google sign-up — ONLY for clients */}
              {profileType === "CLIENT" && (
                <>
                  <button
                    type="button"
                    onClick={onGoogleClick}
                    disabled={googleLoading}
                    className="mt-6 group w-full flex items-center justify-center gap-3 rounded-2xl border border-white/15 bg-white hover:bg-white/95 active:scale-[0.99] text-gray-800 font-semibold py-3.5 transition-all duration-200 disabled:opacity-60 shadow-lg"
                  >
                    {googleLoading ? (
                      <div className="w-5 h-5 border-2 border-gray-400 border-t-gray-700 rounded-full animate-spin" />
                    ) : (
                      <>
                        <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.83z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.83C6.71 7.31 9.14 5.38 12 5.38z" />
                        </svg>
                        Continuar con Google
                      </>
                    )}
                  </button>

                  <div className="my-5 flex items-center gap-4">
                    <div className="h-px flex-1 bg-white/10" />
                    <span className="text-xs text-white/40">o con correo</span>
                    <div className="h-px flex-1 bg-white/10" />
                  </div>
                </>
              )}

              {/* Continue button */}
              <button
                type="button"
                disabled={profileType === null}
                onClick={() => {
                  trackRegister("reg_type", { flow: profileType });
                  setTermsAccepted(false);
                  setStep("form");
                }}
                className={`${profileType === "CLIENT" ? "" : "mt-6"} group relative w-full overflow-hidden rounded-2xl bg-gradient-to-r from-fuchsia-600 via-violet-600 to-fuchsia-600 bg-[length:200%_100%] bg-left hover:bg-right font-semibold text-white py-3.5 text-base flex items-center justify-center gap-2 shadow-[0_15px_40px_rgba(168,85,247,0.35)] transition-[background-position,transform] duration-500 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:from-white/10 disabled:to-white/10`}
              >
                <span className="relative z-10 flex items-center gap-2">
                  {profileType === null ? "Elige una opción" : "Continuar"}
                  {profileType !== null && (
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  )}
                </span>
              </button>

              {/* Trust indicators */}
              <div className="mt-6 flex items-center justify-center gap-5 text-[11px] text-white/40">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/70" />
                  <span>Verificado</span>
                </div>
                <span className="h-3 w-px bg-white/10" />
                <div className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-sky-400/70" />
                  <span>Privado</span>
                </div>
                <span className="h-3 w-px bg-white/10" />
                <div className="flex items-center gap-1.5">
                  <Heart className="h-3.5 w-3.5 text-fuchsia-400/70" />
                  <span>Gratis</span>
                </div>
              </div>
            </div>
          ) : step === "form" ? (
            <div className="relative p-0 sm:p-8">
              {/* Selected type chip (profesionales en el teléfono: su formulario
                  ya lo dice) */}
              {selected && (() => {
                const SelectedIcon = selected.icon;
                return (
                  <div className={`mb-5 items-center justify-between gap-3 ${isProForm ? "hidden lg:flex" : "flex"}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isGoogleFlow) {
                          window.location.href = "/register/tipo-cuenta";
                          return;
                        }
                        setStep("choose");
                        setTermsAccepted(false);
                      }}
                      className="flex items-center gap-1.5 text-sm text-white/50 hover:text-white/80 transition rounded-lg px-2 py-1 -mx-2 hover:bg-white/5"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Cambiar
                    </button>
                    <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5">
                      <div
                        className={`h-5 w-5 rounded-md bg-gradient-to-br ${selected.iconGradient} flex items-center justify-center`}
                      >
                        <SelectedIcon className="h-3 w-3 text-white" />
                      </div>
                      <span className="text-xs font-semibold text-white/80">{selected.title}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Promo banner for professionals (en el teléfono va como píldora
                  en la cabecera) */}
              {isProfessional && (
                <div className={`relative overflow-hidden rounded-2xl border border-fuchsia-400/30 bg-gradient-to-r from-fuchsia-600/20 via-violet-600/20 to-pink-600/20 p-5 mb-6 ${isProForm ? "hidden lg:block" : ""}`}>
                  <div className="absolute top-0 right-0 h-24 w-24 rounded-full bg-fuchsia-500/10 blur-3xl" />
                  <div className="absolute bottom-0 left-0 h-16 w-16 rounded-full bg-violet-500/10 blur-2xl" />
                  <div className="relative flex items-center gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500/30 to-violet-500/30 border border-fuchsia-400/20">
                      <Gift className="h-6 w-6 text-fuchsia-300" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-amber-400" />
                        <span className="text-sm font-bold text-white"><TrialText prefix="Promo: " /></span>
                      </div>
                      <p className="mt-0.5 text-xs text-white/60 leading-relaxed">
                        Regístrate ahora y publica sin costo durante tu periodo de
                        prueba.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {registerError && (
                <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  {registerError}
                </div>
              )}

              {isProfessional ? (
                <ProfessionalRegisterForm
                  termsAccepted={termsAccepted}
                  onOpenTerms={() => setTermsOpen(true)}
                  onCollectData={(data) => {
                    if (isGoogleFlow) {
                      setPendingFormData(data);
                      setRegisteredEmail(data.email);
                      setRegisterError(null);
                      createAccountFromGoogle(data);
                    } else {
                      submitForm(data);
                    }
                  }}
                  onBack={() => {
                    if (isGoogleFlow) {
                      window.location.href = "/register/tipo-cuenta";
                      return;
                    }
                    setStep("choose");
                    setTermsAccepted(false);
                  }}
                  galleryFiles={galleryFiles}
                  submitting={registering}
                  uploadPct={uploadPct}
                  processingPhotos={processingPhotos}
                  galleryPreviews={galleryPreviews}
                  onGalleryAdd={handleGalleryAdd}
                  onGalleryRemove={removeGalleryItem}
                  galleryInputRef={galleryInputRef}
                  minPhotos={MIN_PHOTOS}
                  maxPhotos={MAX_PHOTOS}
                  initialEmail={googlePending?.email}
                  initialDisplayName={googlePending?.displayName}
                  lockEmail={isGoogleFlow}
                  skipPassword={isGoogleFlow}
                />
              ) : (
                <AuthForm
                  mode="register"
                  initialProfileType={profileType ?? undefined}
                  lockProfileType
                  termsAccepted={termsAccepted}
                  onOpenTerms={() => setTermsOpen(true)}
                  onCollectData={submitForm}
                  funnelFlow={profileType ?? undefined}
                />
              )}
            </div>
          ) : null}
        </div>

        {/* Footer link (en el formulario de profesionales quedaba bajo la
            barra fija de botones en el teléfono) */}
        <p className={`mt-6 text-center text-sm text-white/45 ${isProForm ? "hidden sm:block" : ""}`}>
          ¿Ya tienes cuenta?{" "}
          <Link
            href="/login"
            className="font-semibold text-fuchsia-300 hover:text-fuchsia-200 underline-offset-4 hover:underline transition"
          >
            Inicia sesión
          </Link>
        </p>
        </div>
      </div>

      {/* Terms Modal */}
      <TermsModal
        isOpen={termsOpen}
        onClose={() => setTermsOpen(false)}
        onAccept={() => {
          setTermsAccepted(true);
          setTermsOpen(false);
        }}
        type={termsType}
      />
    </div>
    </>
  );
}

function OptionCard({
  option,
  selected,
  onSelect,
}: {
  option: OptionConfig;
  selected: boolean;
  onSelect: () => void;
}) {
  const Icon = option.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`group relative w-full text-left rounded-2xl border p-4 transition-all duration-200 overflow-hidden ${
        selected
          ? `bg-gradient-to-br ${option.accent} ${option.ringColor} ring-2 shadow-[0_10px_40px_rgba(168,85,247,0.15)]`
          : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06] hover:-translate-y-0.5"
      }`}
    >
      <div className="relative flex items-center gap-4">
        {/* Icon */}
        <div
          className={`relative h-12 w-12 shrink-0 rounded-xl flex items-center justify-center transition-transform duration-300 ${
            selected
              ? `bg-gradient-to-br ${option.iconGradient} shadow-lg scale-105`
              : "bg-white/5 border border-white/10 group-hover:scale-105"
          }`}
        >
          <Icon
            className={`h-5 w-5 transition-colors ${selected ? "text-white" : "text-white/75"}`}
          />
          {selected && (
            <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-500 border-2 border-[#0d0e1a] flex items-center justify-center">
              <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />
            </span>
          )}
        </div>

        {/* Text */}
        <div className="min-w-0 flex-1">
          {/* La etiqueta va en línea con el título: flotando en la esquina se
              montaba sobre el nombre en pantallas angostas. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={`font-semibold transition-colors ${
                selected ? "text-white" : "text-white/95"
              }`}
            >
              {option.title}
            </span>
            {option.badge && (
              <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-400/40 bg-fuchsia-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-fuchsia-200">
                <Sparkles className="h-2.5 w-2.5" />
                {option.badge.text}
              </span>
            )}
          </div>
          <div className="text-xs sm:text-sm text-white/55 mt-0.5 leading-relaxed">
            {option.description}
          </div>
        </div>
      </div>
    </button>
  );
}
