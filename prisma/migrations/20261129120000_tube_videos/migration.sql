-- UZEED Videos: videos subidos por usuarios, vistas, reacciones e ingresos.
DO $$ BEGIN
  CREATE TYPE "TubeVideoStatus" AS ENUM ('PROCESSING', 'PUBLISHED', 'HIDDEN', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "TubeVideo" (
  "id" UUID NOT NULL,
  "ownerId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "category" TEXT,
  "videoUrl" TEXT NOT NULL,
  "thumbnailUrl" TEXT,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  "width" INTEGER,
  "height" INTEGER,
  "sizeBytes" BIGINT NOT NULL DEFAULT 0,
  "status" "TubeVideoStatus" NOT NULL DEFAULT 'PUBLISHED',
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "likeCount" INTEGER NOT NULL DEFAULT 0,
  "dislikeCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TubeVideo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TubeView" (
  "id" UUID NOT NULL,
  "videoId" UUID NOT NULL,
  "viewerId" UUID,
  "visitorId" TEXT,
  "country" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TubeView_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TubeReaction" (
  "id" UUID NOT NULL,
  "videoId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "value" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TubeReaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "TubeEarning" (
  "id" UUID NOT NULL,
  "ownerId" UUID NOT NULL,
  "videoId" UUID,
  "amountClp" INTEGER NOT NULL,
  "source" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TubeEarning_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TubeVideo_status_createdAt_idx" ON "TubeVideo"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "TubeVideo_status_viewCount_idx" ON "TubeVideo"("status", "viewCount");
CREATE INDEX IF NOT EXISTS "TubeVideo_ownerId_createdAt_idx" ON "TubeVideo"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "TubeView_videoId_createdAt_idx" ON "TubeView"("videoId", "createdAt");
CREATE INDEX IF NOT EXISTS "TubeView_videoId_visitorId_createdAt_idx" ON "TubeView"("videoId", "visitorId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "TubeReaction_videoId_userId_key" ON "TubeReaction"("videoId", "userId");
CREATE INDEX IF NOT EXISTS "TubeReaction_userId_idx" ON "TubeReaction"("userId");
CREATE INDEX IF NOT EXISTS "TubeEarning_ownerId_createdAt_idx" ON "TubeEarning"("ownerId", "createdAt");
CREATE INDEX IF NOT EXISTS "TubeEarning_videoId_idx" ON "TubeEarning"("videoId");

DO $$ BEGIN
  ALTER TABLE "TubeVideo" ADD CONSTRAINT "TubeVideo_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TubeView" ADD CONSTRAINT "TubeView_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "TubeVideo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TubeReaction" ADD CONSTRAINT "TubeReaction_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "TubeVideo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TubeReaction" ADD CONSTRAINT "TubeReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TubeEarning" ADD CONSTRAINT "TubeEarning_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "TubeEarning" ADD CONSTRAINT "TubeEarning_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "TubeVideo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
