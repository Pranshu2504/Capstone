-- Personal details collected during profile setup, for recommendations.
ALTER TABLE "User"
  ADD COLUMN "shopsFor" TEXT,
  ADD COLUMN "birthDate" DATE,
  ADD COLUMN "heightCm" INTEGER,
  ADD COLUMN "weightKg" INTEGER,
  ADD COLUMN "fitPreference" TEXT,
  ADD COLUMN "topSize" TEXT,
  ADD COLUMN "bottomSize" TEXT,
  ADD COLUMN "shoeSize" TEXT,
  ADD COLUMN "occupation" TEXT,
  ADD COLUMN "dressCode" TEXT,
  ADD COLUMN "occasions" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "relationshipStatus" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "temperatureFeel" TEXT,
  ADD COLUMN "skinUndertone" TEXT,
  ADD COLUMN "avoid" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "profileCompletedAt" TIMESTAMP(3);

-- Accounts that already chose style words have effectively been set up; don't
-- send them back through onboarding.
UPDATE "User" SET "profileCompletedAt" = CURRENT_TIMESTAMP
WHERE array_length("moodKeywords", 1) > 0 AND "supabaseId" IS NOT NULL;
