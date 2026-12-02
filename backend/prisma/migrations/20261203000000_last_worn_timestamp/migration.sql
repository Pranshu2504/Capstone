-- lastWorn was free text and the wear route always wrote 'Today', so a garment
-- stayed "worn today" forever. Store the actual time instead. Old 'Today'
-- values become the row's last update (when that wear was logged); anything
-- else unparseable becomes NULL (never worn).
ALTER TABLE "WardrobeItem"
  ALTER COLUMN "lastWorn" TYPE TIMESTAMP(3)
  USING (CASE WHEN lower(trim("lastWorn")) = 'today' THEN "updatedAt" ELSE NULL END);
