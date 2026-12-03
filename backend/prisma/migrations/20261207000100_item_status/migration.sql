-- Laundry and lent-out pieces are not suggested.
ALTER TABLE "WardrobeItem" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'available';
