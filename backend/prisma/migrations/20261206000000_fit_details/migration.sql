-- Sizes for fit checks. All optional.
ALTER TABLE "User"
  ADD COLUMN "chestCm" INTEGER,
  ADD COLUMN "waistCm" INTEGER,
  ADD COLUMN "brandSizes" JSONB;

ALTER TABLE "WardrobeItem"
  ADD COLUMN "sizeLabel" TEXT,
  ADD COLUMN "brand" TEXT;
