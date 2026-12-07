-- Prueba gratis que termina por tope de contactos. Sólo agrega una columna.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "trialContactCapAt" TIMESTAMP(3);
