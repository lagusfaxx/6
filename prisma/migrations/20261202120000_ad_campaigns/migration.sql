-- Publicidad directa: banners que compran comercios y páginas, revisados por el equipo.
ALTER TYPE "PaymentIntentPurpose" ADD VALUE IF NOT EXISTS 'AD_CAMPAIGN';

DO $$ BEGIN
  CREATE TYPE "AdCampaignStatus" AS ENUM ('PENDING_REVIEW', 'AWAITING_PAYMENT', 'ACTIVE', 'PAUSED', 'REJECTED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AdCampaign" (
  "id" UUID NOT NULL,
  "advertiserId" UUID NOT NULL,
  "businessName" TEXT NOT NULL,
  "contactPhone" TEXT,
  "planCode" TEXT NOT NULL,
  "slots" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "zones" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "imageUrl" TEXT NOT NULL,
  "imageWidth" INTEGER NOT NULL,
  "imageHeight" INTEGER NOT NULL,
  "linkUrl" TEXT NOT NULL,
  "altText" TEXT,
  "durationUnits" INTEGER NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "priceClp" INTEGER NOT NULL,
  "status" "AdCampaignStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "rejectReason" TEXT,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "paidWith" TEXT,
  "paymentIntentId" UUID,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AdCampaign_status_endsAt_idx" ON "AdCampaign"("status", "endsAt");
CREATE INDEX IF NOT EXISTS "AdCampaign_advertiserId_idx" ON "AdCampaign"("advertiserId");

CREATE TABLE IF NOT EXISTS "AdCampaignDay" (
  "campaignId" UUID NOT NULL,
  "day" DATE NOT NULL,
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "AdCampaignDay_pkey" PRIMARY KEY ("campaignId", "day")
);

DO $$ BEGIN
  ALTER TABLE "AdCampaign" ADD CONSTRAINT "AdCampaign_advertiserId_fkey" FOREIGN KEY ("advertiserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AdCampaignDay" ADD CONSTRAINT "AdCampaignDay_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
