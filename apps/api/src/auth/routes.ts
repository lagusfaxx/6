import { Router } from "express";
import { getBillingSettings, getBillingSettingsSync, requiresTrialChoice } from "../lib/billingSettings";
import argon2 from "argon2";
import crypto from "crypto";
import multer from "multer";
import path from "path";
import rateLimit from "express-rate-limit";
import { prisma } from "../db";
import { missingProfileFields } from "../lib/profileCompletion";
import { nearestMetroStation, publicMetro } from "../lib/metroStations";
import { Prisma } from "@prisma/client";
import { loginInputSchema, registerInputSchema, quickRegisterSchema, normalizeQuickReplies } from "@uzeed/shared";
import { autoReplyFields } from "../messages/autoReply";
import { asyncHandler } from "../lib/asyncHandler";
import { config } from "../config";
import { emitAdminEvent } from "../lib/adminEvents";
import { redeemReferralCode } from "../referral/redeem";
import { LocalStorageProvider } from "../storage/localStorageProvider";
import { validateUploadedFile } from "../lib/uploads";
import { optimizeUploadedImage } from "../lib/imageOptimizer";
import { sendSetPasswordEmail, consumeVerifiedEmail, isEmailVerified } from "./verification";
import { createFlowPayment } from "../khipu/client";
import {
  createProfessionalUser,
  InsufficientGalleryPhotosError,
  MIN_PROFESSIONAL_GALLERY_PHOTOS,
} from "./createProfessional";
import { googleAuthRouter } from "./google";
import { twoFactorRouter, isPanelStaff } from "./twoFactor";
import {
  createProfessionalForumThread,
  geocodeAddress,
} from "./registerHelpers";
import { safeUploadFilename } from "../lib/uploadFilename";
import { parseServiceCategories, primaryFromServiceCategories } from "../lib/serviceCategories";
import { findUserWithPhone } from "../profile/phoneChange";
import { deviceLimitReached, recordAccountSignal, visitorIdFromRequest } from "../risk/accountRisk";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { error: "TOO_MANY_ATTEMPTS", message: "Demasiados intentos. Intenta en 15 minutos." },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});

export const authRouter = Router();

// Google OAuth (public, no password). Mounted before other routes so the
// /auth/google/* paths don't get caught by anything else.
authRouter.use(googleAuthRouter);

// Two-factor authentication endpoints (TOTP / Google Authenticator).
authRouter.use(twoFactorRouter);

function persistSession(req: any): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((err: unknown) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function normalizeProfileType(input: string) {
  const value = input.trim().toUpperCase();
  if (
    value.includes("MOTEL") ||
    value.includes("HOTEL") ||
    value.includes("NIGHT") ||
    value.includes("ESTABLEC")
  )
    return "ESTABLISHMENT";
  if (
    value.includes("TIENDA") ||
    value.includes("SHOP") ||
    value.includes("SEX")
  )
    return "SHOP";
  if (value.includes("PROFESIONAL") || value.includes("EXPERIENCIA"))
    return "PROFESSIONAL";
  if (value.includes("CLIENT")) return "CLIENT";
  return value;
}

// Gallery uploads for /register (professionals) and /quick-register. The
// photos travel in the same request that creates the account so the server
// can enforce the minimum before the professional exists.
const quickRegisterStorage = new LocalStorageProvider({
  baseDir: config.storageDir,
  publicPathPrefix: `${config.apiUrl.replace(/\/$/, "")}/uploads`,
});

const quickRegisterDisk = multer.diskStorage({
  destination: async (_req, _file, cb) => {
    await quickRegisterStorage.ensureBaseDir();
    cb(null, config.storageDir);
  },
  filename: (_req, file, cb) => {
    cb(null, safeUploadFilename(file));
  },
});

const quickRegisterUpload = multer({
  storage: quickRegisterDisk,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = (file.mimetype || "").toLowerCase().startsWith("image/");
    if (!ok) return cb(new Error("INVALID_FILE_TYPE"));
    return cb(null, true);
  },
});

authRouter.post(
  "/register",
  authLimiter,
  // Professionals send multipart with their gallery photos; every other
  // profile type sends JSON, which multer leaves untouched.
  quickRegisterUpload.fields([{ name: "gallery", maxCount: 6 }]),
  asyncHandler(async (req, res) => {
    const payload = { ...req.body } as Record<string, any>;
    if (req.is("multipart/form-data")) {
      // Multipart fields arrive as strings: coerce them to what the schema
      // expects (same treatment as /auth/google/complete).
      for (const key of Object.keys(payload)) {
        if (payload[key] === "") payload[key] = undefined;
      }
      for (const key of ["latitude", "longitude"]) {
        if (payload[key] !== undefined) payload[key] = Number(payload[key]);
      }
      payload.acceptTerms = payload.acceptTerms === "true";
      if (payload.autoReplyEnabled !== undefined) {
        payload.autoReplyEnabled = payload.autoReplyEnabled === "true";
      }
      if (typeof payload.quickReplies === "string") {
        try {
          payload.quickReplies = JSON.parse(payload.quickReplies);
        } catch {
          payload.quickReplies = undefined;
        }
      }
    }
    if (typeof payload.profileType === "string") {
      payload.profileType = normalizeProfileType(payload.profileType);
    }
    const parsed = registerInputSchema.safeParse(payload);
    if (!parsed.success) {
      const profileTypeIssue = parsed.error.issues.find((issue) =>
        issue.path.includes("profileType"),
      );
      if (profileTypeIssue) {
        console.error("[auth/register] invalid profileType", {
          profileType: payload.profileType,
          email: payload.email,
          username: payload.username,
        });
        return res.status(400).json({
          error: "PROFILE_TYPE_INVALID",
          message:
            "Tipo de perfil inválido. Actualiza la página e intenta nuevamente.",
        });
      }
      return res
        .status(400)
        .json({ error: "VALIDATION", details: parsed.error.flatten() });
    }

    const {
      email: rawEmail,
      password,
      displayName,
      phone,
      gender,
      profileType,
      preferenceGender,
      address,
      city,
      latitude,
      longitude,
      birthdate,
      bio,
      primaryCategory,
      referralCode,
      autoReplyEnabled,
      autoReplyMessage,
      quickReplies,
    } = parsed.data;
    // Tipos de servicio: el registro deja marcar varios (escort, masajes,
    // contenido…). Llegan aparte del esquema; si no viene la lista se usa
    // la categoría de siempre, así un formulario viejo sigue funcionando.
    const serviceCategories =
      profileType === "PROFESSIONAL"
        ? parseServiceCategories(payload.serviceCategories, primaryCategory)
        : [];
    const resolvedPrimaryCategory =
      primaryFromServiceCategories(serviceCategories) || primaryCategory || null;
    const email = rawEmail.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing)
      return res.status(409).json({
        error: "EMAIL_IN_USE",
        message: "Este correo ya está registrado.",
      });

    // Tope de perfiles por aparato (ver risk/accountRisk.ts).
    if (
      (profileType === "PROFESSIONAL" || profileType === "CREATOR") &&
      (await deviceLimitReached(visitorIdFromRequest(req, payload.visitorId)))
    ) {
      return res.status(403).json({ error: "DEVICE_LIMIT", message: "Desde este teléfono ya se crearon 2 perfiles. Si necesitas otro, escríbenos y lo revisamos." });
    }

    // Enforce email verification on the backend. The /verify-code endpoint
    // stores a short-lived verified marker which we consume right before
    // creating the account, exactly once. Without it, anyone could POST
    // /register directly bypassing the email verification UI. Here it is only
    // checked, so a rejected gallery doesn't force the user to get a new code.
    if (!isEmailVerified(email, phone)) {
      return res.status(403).json({
        error: "EMAIL_NOT_VERIFIED",
        message:
          "Debes verificar tu correo antes de crear la cuenta. Solicita un nuevo código.",
      });
    }

    // Auto-generate unique username from displayName
    const baseSlug = slugify(displayName) || "user";
    let username = baseSlug;
    let usernameAttempts = 0;
    while (usernameAttempts < 10) {
      const taken = await prisma.user.findUnique({ where: { username } });
      if (!taken) break;
      username = `${baseSlug}-${crypto.randomInt(1000, 9999)}`;
      usernameAttempts++;
    }

    const passwordHash = await argon2.hash(password);

    // Determine trial period: 90 days (3 months free) for business profiles
    const requiresPayment = ["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(
      profileType,
    );
    const trialDays = requiresPayment ? getBillingSettingsSync().trialDays : 90;
    // Con el cobro encendido, la prueba parte cuando elige cómo empezarla
    // (con tarjeta o sin tarjeta); hasta entonces el perfil queda apagado.
    const needsTrialChoice = await requiresTrialChoice(profileType);
    const shopTrialEndsAt = requiresPayment && !needsTrialChoice
      ? addDays(new Date(), trialDays)
      : null;

    const isBusinessProfile = [
      "PROFESSIONAL",
      "ESTABLISHMENT",
      "SHOP",
    ].includes(profileType);
    const geocoded = isBusinessProfile
      ? await geocodeAddress(address || "")
      : null;
    let safeBirthdate: Date | null = null;
    if (birthdate) {
      const parsedBirthdate = new Date(birthdate);
      if (Number.isNaN(parsedBirthdate.getTime())) {
        return res.status(400).json({
          error: "BIRTHDATE_INVALID",
          message: "La fecha de nacimiento no es válida.",
        });
      }
      const now = new Date();
      let age = now.getFullYear() - parsedBirthdate.getFullYear();
      const m = now.getMonth() - parsedBirthdate.getMonth();
      if (m < 0 || (m === 0 && now.getDate() < parsedBirthdate.getDate())) {
        age -= 1;
      }
      if (age < 18) {
        return res.status(400).json({
          error: "BIRTHDATE_UNDERAGE",
          message: "Debes ser mayor de 18 años.",
        });
      }
      safeBirthdate = parsedBirthdate;
    }
    if (isBusinessProfile) {
      const hasCoordsFromClient =
        Number.isFinite(latitude) && Number.isFinite(longitude);
      const hasCoordsFromGeocode =
        Number.isFinite(geocoded?.latitude) &&
        Number.isFinite(geocoded?.longitude);
      if (!hasCoordsFromClient && !hasCoordsFromGeocode) {
        return res.status(400).json({
          error: "ADDRESS_NOT_VERIFIED",
          message:
            "Debes validar la dirección con Mapbox para publicar tu perfil.",
        });
      }
    }

    // Resolve category for business profiles
    let resolvedCategoryId: string | null = null;
    let resolvedCategoryName: string | null = null;
    if (primaryCategory && isBusinessProfile) {
      const cat = await prisma.category.findFirst({
        where: {
          OR: [
            { slug: primaryCategory },
            { name: { equals: primaryCategory, mode: "insensitive" } },
            { displayName: { equals: primaryCategory, mode: "insensitive" } },
          ],
        },
        select: { id: true, displayName: true, name: true },
      });
      if (cat) {
        resolvedCategoryId = cat.id;
        resolvedCategoryName = cat.displayName || cat.name;
      } else {
        resolvedCategoryName = primaryCategory;
      }
    }

    // Professionals must arrive with the gallery minimum, like quick-register
    // and the Google flow. The photos come in this same request so the
    // account is never created without them: when they were uploaded in a
    // second step, a dropped connection or the "skip" button left published
    // professionals with no photos.
    const galleryUrls: string[] = [];
    if (profileType === "PROFESSIONAL") {
      const files = req.files as { gallery?: Express.Multer.File[] } | undefined;
      const incomingGalleryCount = files?.gallery?.length || 0;
      let galleryUploadFailures = 0;
      for (const gFile of files?.gallery || []) {
        try {
          await validateUploadedFile(gFile, "image");
          const optimized = await optimizeUploadedImage(gFile, "gallery");
          galleryUrls.push(quickRegisterStorage.publicUrl(optimized));
        } catch (err) {
          galleryUploadFailures++;
          console.error("[auth/register] gallery upload failed", { email, error: err });
        }
      }
      if (galleryUrls.length < MIN_PROFESSIONAL_GALLERY_PHOTOS) {
        console.warn("[auth/register] insufficient photos", {
          email,
          incoming: incomingGalleryCount,
          accepted: galleryUrls.length,
          failures: galleryUploadFailures,
        });
        const message =
          galleryUploadFailures > 0
            ? `Algunas de tus fotos no se pudieron procesar. Debes subir al menos ${MIN_PROFESSIONAL_GALLERY_PHOTOS} fotos válidas para registrarte. Intenta de nuevo con otras imágenes (JPG o PNG funcionan mejor).`
            : `Debes subir al menos ${MIN_PROFESSIONAL_GALLERY_PHOTOS} fotos para registrarte.`;
        return res.status(400).json({ error: "INSUFFICIENT_PHOTOS", message });
      }
    }

    if (!consumeVerifiedEmail(email, phone)) {
      return res.status(403).json({
        error: "EMAIL_NOT_VERIFIED",
        message:
          "Debes verificar tu correo antes de crear la cuenta. Solicita un nuevo código.",
      });
    }

    let user;
    try {
      user = await prisma.user.create({
        data: {
          email,
          username,
          signupSource: "form",
          // First validated gallery photo as the profile picture.
          ...(galleryUrls.length ? { avatarUrl: galleryUrls[0] } : {}),
          phone,
          gender: gender || null,
          // Trans no es una categoría (puede ser escort o masajista): se
          // marca por el género "Otro/Trans" con la etiqueta que usan el
          // directorio (/escorts?profileTags=trans) y las tarjetas.
          ...(profileType === "PROFESSIONAL" && gender === "OTHER"
            ? { profileTags: ["trans"] }
            : {}),
          preferenceGender: preferenceGender || null,
          profileType,
          address: address || null,
          city: city || geocoded?.city || null,
          primaryCategory: resolvedPrimaryCategory,
          ...(serviceCategories.length ? { serviceCategories } : {}),
          serviceCategory: resolvedCategoryName || null,
          categoryId: resolvedCategoryId || null,
          latitude: isBusinessProfile
            ? Number(latitude ?? geocoded?.latitude)
            : null,
          longitude: isBusinessProfile
            ? Number(longitude ?? geocoded?.longitude)
            : null,
          termsAcceptedAt: new Date(),
          membershipExpiresAt: null,
          passwordHash,
          displayName: displayName || null,
          bio: bio || null,
          birthdate: safeBirthdate,
          shopTrialEndsAt,
          needsTrialChoice,
          subscriptionPrice:
            profileType === "CREATOR" || profileType === "PROFESSIONAL"
              ? 2500
              : null,
          isOnline: true,
          lastSeen: new Date(),
          role: "USER",
          isVerified: !isBusinessProfile,
          // Respuesta automática configurada durante el registro (solo aplica
          // a profesionales, que son las únicas que ven la pregunta).
          ...(profileType === "PROFESSIONAL"
            ? {
                ...autoReplyFields(autoReplyEnabled, autoReplyMessage),
                // Respuestas rápidas: opcionales.
                quickReplies: normalizeQuickReplies(quickReplies),
              }
            : {}),
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          membershipExpiresAt: true,
          username: true,
          profileType: true,
          gender: true,
          preferenceGender: true,
          isVerified: true,
        },
      });
    } catch (err) {
      // Handle the race where two concurrent requests both pass the
      // findUnique check above — Prisma then throws a P2002 on the unique
      // constraint. Convert it into a friendly 409 instead of a 500.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const target = Array.isArray((err.meta as any)?.target)
          ? ((err.meta as any).target as string[])
          : [];
        if (target.includes("email")) {
          return res.status(409).json({
            error: "EMAIL_IN_USE",
            message: "Este correo ya está registrado.",
          });
        }
        if (target.includes("username")) {
          return res.status(409).json({
            error: "USERNAME_IN_USE",
            message: "Nombre de usuario no disponible. Intenta de nuevo.",
          });
        }
      }
      console.error("[auth/register] create failed", {
        email,
        username,
        profileType,
        error: err,
      });
      throw err;
    }

    // Persist the validated gallery (>= MIN photos, checked above). Locked
    // like every other registration gallery.
    for (const url of galleryUrls) {
      try {
        await prisma.profileMedia.create({
          data: { ownerId: user.id, type: "IMAGE", url, isLocked: true },
        });
      } catch (err) {
        console.error("[auth/register] gallery media failed", { userId: user.id, url, error: err });
      }
    }

    // Regenerate session to prevent session fixation
    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.userId = user.id;
    req.session.role = user.role;

    // Aparato y conexión del registro; puede retener el perfil si es riesgoso.
    await recordAccountSignal(req, user.id, "register", { visitorId: visitorIdFromRequest(req, payload.visitorId) });

    if (user.profileType === "PROFESSIONAL") {
      await createProfessionalForumThread({
        userId: user.id,
        username: user.username,
        displayName: user.displayName || null,
        primaryCategory: resolvedPrimaryCategory,
      }).catch((error) => {
        console.error("[auth/register] failed to create forum thread", {
          userId: user.id,
          error,
        });
      });
    }

    if (isBusinessProfile) {
      await emitAdminEvent({
        type: "profile_verification_requested",
        user: user.username || null,
      }).catch(() => {});
    }

    // ── Referral code redemption (only for PROFESSIONAL registrations) ──
    if (referralCode && profileType === "PROFESSIONAL") {
      try {
        await redeemReferralCode(referralCode.toUpperCase(), user.id);
      } catch (err) {
        console.error("[auth/register] referral redemption failed", {
          userId: user.id,
          referralCode,
          error: err,
        });
        // Non-blocking: registration succeeds even if referral fails
      }
    }

    await persistSession(req);
    return res.json({
      user: {
        ...user,
        /* La misma estación que verá el cliente en la ficha, para que la vista
           previa del estudio no invente nada. */
        nearestMetro:
          user.profileType === "PROFESSIONAL"
            ? publicMetro(nearestMetroStation(user.latitude, user.longitude))
            : null,
        membershipExpiresAt: user.membershipExpiresAt?.toISOString() || null,
      },
    });
  }),
);

/* ── Quick Register (publícate flow — no password required) ── */

function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20);
}

authRouter.post(
  "/quick-register",
  authLimiter,
  quickRegisterUpload.fields([
    { name: "avatar", maxCount: 1 },
    { name: "gallery", maxCount: 6 },
  ]),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const body = {
      ...b,
      latitude: Number(b.latitude),
      longitude: Number(b.longitude),
      acceptTerms: b.acceptTerms === "true" || b.acceptTerms === true,
      baseRate: b.baseRate ? Number(b.baseRate) : undefined,
      minDurationMinutes: b.minDurationMinutes ? Number(b.minDurationMinutes) : undefined,
      acceptsIncalls: b.acceptsIncalls === "true",
      acceptsOutcalls: b.acceptsOutcalls === "true",
      selectedPlan: b.selectedPlan || "free",
    };

    const parsed = quickRegisterSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(400).json({ error: "VALIDATION", details: parsed.error.flatten() });
    }

    const {
      displayName,
      primaryCategory,
      address,
      latitude,
      longitude,
      serviceDescription,
      email: rawEmail,
      phone,
      bio,
      gender,
      birthMonth,
      birthYear,
      baseRate,
      minDurationMinutes,
      acceptsIncalls,
      acceptsOutcalls,
      selectedPlan,
    } = parsed.data;

    const email = rawEmail.toLowerCase().trim();

    // Tope de perfiles por aparato (ver risk/accountRisk.ts).
    if (await deviceLimitReached(visitorIdFromRequest(req, b.visitorId))) {
      return res.status(403).json({ error: "DEVICE_LIMIT", message: "Desde este teléfono ya se crearon 2 perfiles. Si necesitas otro, escríbenos y lo revisamos." });
    }

    // Parse tags from JSON strings
    let profileTags: string[] = [];
    let serviceTags: string[] = [];
    try { if (b.profileTags) profileTags = JSON.parse(b.profileTags); } catch {}
    try { if (b.serviceTags) serviceTags = JSON.parse(b.serviceTags); } catch {}

    // Check for existing users
    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      return res.status(409).json({ error: "EMAIL_IN_USE", message: "Este correo ya está registrado." });
    }

    const existingPhone = await findUserWithPhone(phone);
    if (existingPhone) {
      return res.status(409).json({ error: "PHONE_IN_USE", message: "Este teléfono ya está registrado." });
    }

    // Block quick-register if there is already a PENDING Gold registration
    // with this email. Otherwise the later Gold webhook would try to create
    // a user with an email that now belongs to someone else, leaving the
    // paid Gold registration orphaned.
    //
    // We parse each pending row's formData JSON in memory instead of using a
    // Prisma `contains` substring match, because user-supplied fields like
    // `bio` and `serviceDescription` end up serialized into formData too and
    // a naive substring match could be fooled into blocking arbitrary emails.
    const pendingGoldRows = await prisma.pendingGoldRegistration.findMany({
      where: { status: "PENDING" },
      select: { id: true, formData: true },
    });
    const hasPendingGoldConflict = pendingGoldRows.some((row) => {
      try {
        const parsedData = JSON.parse(row.formData);
        const candidate = typeof parsedData?.email === "string"
          ? parsedData.email.toLowerCase().trim()
          : null;
        return candidate === email;
      } catch {
        return false;
      }
    });
    if (hasPendingGoldConflict) {
      return res.status(409).json({
        error: "EMAIL_IN_USE",
        message:
          "Este correo ya tiene un registro Gold pendiente de pago. Completa el pago o usa otro correo.",
      });
    }

    // Upload gallery photos to disk and collect URLs
    const files = req.files as { avatar?: Express.Multer.File[]; gallery?: Express.Multer.File[] } | undefined;
    const incomingGalleryCount = files?.gallery?.length || 0;
    const galleryUrls: string[] = [];
    let galleryUploadFailures = 0;
    for (const gFile of files?.gallery || []) {
      try {
        await validateUploadedFile(gFile, "image");
        const optimized = await optimizeUploadedImage(gFile, "gallery");
        galleryUrls.push(quickRegisterStorage.publicUrl(optimized));
      } catch (err) {
        galleryUploadFailures++;
        console.error("[auth/quick-register] gallery upload failed", { email, error: err });
      }
    }

    // Enforce the same 3-photo minimum the UI shows. Without this server-side
    // check a request that omits the `gallery` field, or whose images all
    // fail `sharp`/EXIF processing, would silently create a professional
    // with 0–2 photos.
    const MIN_GALLERY_PHOTOS = 3;
    if (galleryUrls.length < MIN_GALLERY_PHOTOS) {
      console.warn("[auth/quick-register] insufficient photos", {
        email,
        incoming: incomingGalleryCount,
        accepted: galleryUrls.length,
        failures: galleryUploadFailures,
      });
      const message =
        galleryUploadFailures > 0
          ? `Algunas de tus fotos no se pudieron procesar. Debes subir al menos ${MIN_GALLERY_PHOTOS} fotos válidas para registrarte. Intenta de nuevo con otras imágenes (formatos JPG o PNG funcionan mejor).`
          : `Debes subir al menos ${MIN_GALLERY_PHOTOS} fotos para registrarte.`;
      return res.status(400).json({ error: "INSUFFICIENT_PHOTOS", message });
    }

    // El Gold pagado al registrarse sólo existe con el cobro encendido; si está
    // apagado el registro es libre, como siempre.
    const billingOn = (await getBillingSettings()).enabled;
    const goldProduct = billingOn
      ? await prisma.promoProduct.findFirst({
          where: { kind: "PLAN", code: "GOLD", isActive: true },
          orderBy: { sortOrder: "asc" },
        })
      : null;
    const isGold = selectedPlan === "gold" && Boolean(goldProduct);

    // ── GOLD PLAN: save to PendingGoldRegistration, redirect to Flow ──
    if (isGold && goldProduct) {
      const GOLD_PRICE = goldProduct.priceClp;

      const pending = await prisma.pendingGoldRegistration.create({
        data: {
          formData: JSON.stringify({
            displayName, primaryCategory, address, latitude, longitude,
            serviceDescription, email, phone, bio, gender,
            birthMonth, birthYear, profileTags, serviceTags,
            baseRate, minDurationMinutes, acceptsIncalls, acceptsOutcalls,
          }),
          fileUrls: JSON.stringify(galleryUrls),
        },
      });

      try {
        const appUrl = config.appUrl.replace(/\/$/, "");
        const apiUrl = config.apiUrl.replace(/\/$/, "");

        const payment = await createFlowPayment({
          commerceOrder: pending.id,
          subject: `Plan Gold — Publícate en UZEED (${goldProduct.duration} días)`,
          currency: "CLP",
          amount: GOLD_PRICE,
          email,
          urlConfirmation: `${apiUrl}/webhooks/flow/payment`,
          urlReturn: `${appUrl}/pago/exitoso?ref=${pending.id}`,
        });

        await prisma.pendingGoldRegistration.update({
          where: { id: pending.id },
          data: { flowToken: payment.token },
        });

        const redirectUrl = `${payment.url}?token=${payment.token}`;
        console.log("[auth/quick-register] Gold pending created", { pendingId: pending.id });
        return res.json({ ok: true, paymentUrl: redirectUrl });
      } catch (err) {
        // Flow failed — clean up pending record
        await prisma.pendingGoldRegistration.delete({ where: { id: pending.id } }).catch(() => {});
        console.error("[auth/quick-register] Flow payment creation failed", { error: err });
        return res.status(502).json({ error: "PAYMENT_UNAVAILABLE", message: "No se pudo procesar el pago. Intenta de nuevo." });
      }
    }

    // ── FREE PLAN: create user immediately ──
    let user;
    try {
      const created = await createProfessionalUser({
        displayName, primaryCategory, address, latitude, longitude,
        serviceDescription, email, phone, bio, gender,
        birthMonth, birthYear, profileTags, serviceTags,
        baseRate, minDurationMinutes, acceptsIncalls, acceptsOutcalls,
        galleryUrls,
        tier: "SILVER",
      });
      user = created.user;
    } catch (err: any) {
      // Handle the race where two concurrent quick-register calls pass the
      // uniqueness checks simultaneously, or createProfessionalUser itself
      // rejects a duplicate email.
      if (err?.code === "EMAIL_IN_USE" || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) {
        return res.status(409).json({ error: "EMAIL_IN_USE", message: "Este correo ya está registrado." });
      }
      if (err instanceof InsufficientGalleryPhotosError) {
        return res.status(400).json({
          error: "INSUFFICIENT_PHOTOS",
          message: `Debes subir al menos 3 fotos válidas para registrarte.`,
        });
      }
      console.error("[auth/quick-register] createProfessionalUser failed", { email, error: err });
      throw err;
    }

    // Aparato y conexión del registro; puede retener el perfil si es riesgoso.
    await recordAccountSignal(req, user.id, "register", { visitorId: visitorIdFromRequest(req, b.visitorId) });

    // Create forum thread
    await createProfessionalForumThread({
      userId: user.id,
      username: user.username,
      displayName: user.displayName || null,
      avatarUrl: null,
      primaryCategory,
    }).catch((err) => {
      console.error("[auth/quick-register] forum thread failed", { userId: user.id, error: err });
    });

    // Notify admin
    await emitAdminEvent({
      type: "profile_verification_requested",
      user: user.username || null,
    }).catch(() => {});

    return res.json({ ok: true, message: "Perfil creado exitosamente." });
  }),
);

authRouter.post(
  "/login",
  authLimiter,
  asyncHandler(async (req, res) => {
    const parsed = loginInputSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: "VALIDATION", details: parsed.error.flatten() });

    const { email: rawEmail, password } = parsed.data;
    const email = rawEmail.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) return res.status(401).json({ error: "INVALID_CREDENTIALS" });

    const ok = await argon2.verify(user.passwordHash, password);
    if (!ok) return res.status(401).json({ error: "INVALID_CREDENTIALS" });

    // Regenerate session to prevent session fixation
    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.userId = user.id;
    req.session.role = user.role;

    void recordAccountSignal(req, user.id, "login");

    // 2FA enforcement for admins: if the account is an admin (by role or by
    // configured admin email) and has TOTP enrolled, hold the session in a
    // "pending" state. requireAdmin will refuse to authorize admin routes
    // until POST /auth/2fa/verify clears the flag.
    // Administración y equipo (MODERATOR) por igual: quien entra al panel
    // pasa por el doble factor.
    const isAdmin = isPanelStaff(user);
    const requires2FA = isAdmin && (user as any).twoFactorEnabled === true;
    const requires2FASetup = isAdmin && !((user as any).twoFactorEnabled === true);
    (req.session as any).twoFactorPending = requires2FA;

    await persistSession(req);

    await prisma.user.update({
      where: { id: user.id },
      data: { isOnline: true, lastSeen: new Date() },
    });

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        username: user.username,
        profileType: user.profileType,
        gender: user.gender,
        preferenceGender: user.preferenceGender,
        role: user.role,
        membershipExpiresAt: user.membershipExpiresAt?.toISOString() || null,
        isVerified: (user as any).isVerified ?? true,
      },
      requires2FA,
      requires2FASetup,
    });
  }),
);

authRouter.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const userId = req.session.userId;
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "LOGOUT_FAILED" });
      res.clearCookie("uzeed_session");
      return res.json({ ok: true });
    });
    if (userId) {
      await prisma.user
        .update({
          where: { id: userId },
          data: { isOnline: false },
        })
        .catch(() => undefined);
    }
  }),
);

authRouter.post(
  "/ping",
  asyncHandler(async (req, res) => {
    if (!req.session.userId)
      return res.status(401).json({ error: "UNAUTHENTICATED" });
    const now = new Date();
    await prisma.user.update({
      where: { id: req.session.userId },
      data: {
        isOnline: true,
        lastSeen: now,
      },
    });
    return res.json({ ok: true, lastSeen: now.toISOString() });
  }),
);

authRouter.get(
  "/me",
  asyncHandler(async (req, res) => {
    if (!req.session.userId)
      return res.status(401).json({ error: "UNAUTHENTICATED" });
    const baseSelect = {
      id: true,
      email: true,
      displayName: true,
      role: true,
      membershipExpiresAt: true,
      shopTrialEndsAt: true,
      createdAt: true,
      username: true,
      profileType: true,
      gender: true,
      preferenceGender: true,
      avatarUrl: true,
      address: true,
      phone: true,
      bio: true,
      coverUrl: true,
      coverPositionX: true,
      coverPositionY: true,
      subscriptionPrice: true,
      serviceCategory: true,
      serviceDescription: true,
      heightCm: true,
      weightKg: true,
      measurements: true,
      hairColor: true,
      skinTone: true,
      languages: true,
      serviceStyleTags: true,
      availabilityNote: true,
      baseRate: true,
      minDurationMinutes: true,
      acceptsIncalls: true,
      acceptsOutcalls: true,
      city: true,
      latitude: true,
      longitude: true,
      allowFreeMessages: true,
      birthdate: true,
      isVerified: true,
      isActive: true,
      twoFactorEnabled: true,
    };
    const extendedSelect = {
      ...baseSelect,
      primaryCategory: true,
      serviceCategories: true,
      profileTags: true,
      serviceTags: true,
      profileCompletedAt: true,
      undisclosedFields: true,
      businessOpen: true,
      businessPublished: true,
      riskHoldAt: true,
    };
    let user: any;
    try {
      user = await prisma.user.findUnique({
        where: { id: req.session.userId },
        select: extendedSelect,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError ||
        err instanceof Prisma.PrismaClientValidationError
      ) {
        // New columns not yet in DB — fallback
        user = await prisma.user.findUnique({
          where: { id: req.session.userId },
          select: baseSelect,
        });
        if (user) {
          user.primaryCategory = null;
          user.serviceCategories = [];
          user.profileTags = [];
          user.serviceTags = [];
          user.profileCompletedAt = null;
          user.undisclosedFields = [];
        }
      } else {
        throw err;
      }
    }
    if (!user) return res.json({ user: null });

    // Add subscription status info
    const requiresPayment = ["PROFESSIONAL", "ESTABLISHMENT", "SHOP"].includes(
      user.profileType,
    );
    const now = new Date();
    const membershipActive = user.membershipExpiresAt
      ? user.membershipExpiresAt.getTime() > now.getTime()
      : false;
    const trialActive = user.shopTrialEndsAt
      ? user.shopTrialEndsAt.getTime() > now.getTime()
      : false;
    const subscriptionActive = requiresPayment
      ? membershipActive || trialActive
      : true;

    /* Qué le falta a la ficha para aparecer en más búsquedas. Ya no retiene la
       publicación — el perfil sale al aire igual —, pero el panel lo necesita
       en cada pantalla para el puntaje de visibilidad y el recordatorio. */
    let profileCompletion:
      | { complete: boolean; missing: { key: string; label: string; tab: string }[] }
      | undefined;
    if (user.profileType === "PROFESSIONAL") {
      const photoCount = await prisma.profileMedia.count({
        where: { ownerId: user.id, type: "IMAGE" },
      });
      const missing = missingProfileFields(user as any, photoCount);
      profileCompletion = { complete: missing.length === 0, missing };
    }

    return res.json({
      user: {
        ...user,
        membershipExpiresAt: user.membershipExpiresAt?.toISOString() || null,
        shopTrialEndsAt: user.shopTrialEndsAt?.toISOString() || null,
        subscriptionActive,
        requiresPayment,
        profileCompletion,
        twoFactorPending: Boolean((req.session as any).twoFactorPending),
        // Retenida por riesgo: la web la manda a verificarse (/cuenta/verificar).
        accountHold: Boolean(user.riskHoldAt),
      },
    });
  }),
);
