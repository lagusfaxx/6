-- Café con piernas: tablas nuevas. No toca ninguna tabla existente.
CREATE TABLE IF NOT EXISTS "Cafe" (
  "id" UUID NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "comuna" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "phone" TEXT,
  "websiteUrl" TEXT,
  "description" TEXT,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "photos" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "googlePlaceId" TEXT,
  "googleRating" DOUBLE PRECISION,
  "googleRatingCount" INTEGER,
  "googleReviews" JSONB,
  "googlePhotos" JSONB,
  "googleMapsUri" TEXT,
  "openingHours" JSONB,
  "googleSyncedAt" TIMESTAMP(3),
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Cafe_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Cafe_slug_key" ON "Cafe"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "Cafe_googlePlaceId_key" ON "Cafe"("googlePlaceId");
CREATE INDEX IF NOT EXISTS "Cafe_isPublished_comuna_idx" ON "Cafe"("isPublished", "comuna");

CREATE TABLE IF NOT EXISTS "CafeReview" (
  "id" UUID NOT NULL,
  "cafeId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "stars" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CafeReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CafeReview_cafeId_userId_key" ON "CafeReview"("cafeId", "userId");
CREATE INDEX IF NOT EXISTS "CafeReview_cafeId_createdAt_idx" ON "CafeReview"("cafeId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "CafeReview" ADD CONSTRAINT "CafeReview_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "Cafe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "CafeReview" ADD CONSTRAINT "CafeReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
