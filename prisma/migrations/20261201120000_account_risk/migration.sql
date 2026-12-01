-- Detección de cuentas falsas o creadas en serie desde un mismo aparato.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "riskScore" INTEGER;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "riskReasons" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "riskHoldAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "riskReviewedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "AccountSignal" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "visitorId" TEXT,
  "ipHash" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountSignal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AccountSignal_userId_idx" ON "AccountSignal"("userId");
CREATE INDEX IF NOT EXISTS "AccountSignal_visitorId_idx" ON "AccountSignal"("visitorId");
CREATE INDEX IF NOT EXISTS "AccountSignal_ipHash_createdAt_idx" ON "AccountSignal"("ipHash", "createdAt");
CREATE INDEX IF NOT EXISTS "User_riskHoldAt_idx" ON "User"("riskHoldAt") WHERE "riskHoldAt" IS NOT NULL;

DO $$ BEGIN
  ALTER TABLE "AccountSignal" ADD CONSTRAINT "AccountSignal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
