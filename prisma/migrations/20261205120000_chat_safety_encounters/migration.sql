-- Bloqueos en el chat y solicitudes de encuentro. Sólo agrega tablas.
CREATE TABLE IF NOT EXISTS "UserBlock" (
  "id" UUID NOT NULL,
  "blockerId" UUID NOT NULL,
  "blockedId" UUID NOT NULL,
  "reported" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");
CREATE INDEX IF NOT EXISTS "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");
DO $$ BEGIN
  ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "EncounterRequest" (
  "id" UUID NOT NULL,
  "clientId" UUID NOT NULL,
  "professionalId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "asap" BOOLEAN NOT NULL DEFAULT false,
  "date" TEXT,
  "time" TEXT,
  "place" TEXT NOT NULL,
  "comuna" TEXT,
  "comment" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "respondedVia" TEXT,
  "waMessageId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EncounterRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EncounterRequest_clientId_createdAt_idx" ON "EncounterRequest"("clientId", "createdAt");
CREATE INDEX IF NOT EXISTS "EncounterRequest_professionalId_status_idx" ON "EncounterRequest"("professionalId", "status");
CREATE INDEX IF NOT EXISTS "EncounterRequest_status_expiresAt_idx" ON "EncounterRequest"("status", "expiresAt");
DO $$ BEGIN
  ALTER TABLE "EncounterRequest" ADD CONSTRAINT "EncounterRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "EncounterRequest" ADD CONSTRAINT "EncounterRequest_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
