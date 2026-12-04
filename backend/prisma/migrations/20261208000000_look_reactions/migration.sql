CREATE TABLE "LookReaction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "itemIds" TEXT[],
  "liked" BOOLEAN NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LookReaction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LookReaction_userId_createdAt_idx" ON "LookReaction"("userId", "createdAt");
ALTER TABLE "LookReaction" ADD CONSTRAINT "LookReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LookReaction" ENABLE ROW LEVEL SECURITY;
