CREATE TABLE "LookShare" (
  "id" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "itemIds" TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LookShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LookShare_token_key" ON "LookShare"("token");
CREATE INDEX "LookShare_userId_idx" ON "LookShare"("userId");
ALTER TABLE "LookShare" ADD CONSTRAINT "LookShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Opinion" (
  "id" TEXT NOT NULL,
  "shareId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Opinion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Opinion_shareId_idx" ON "Opinion"("shareId");
ALTER TABLE "Opinion" ADD CONSTRAINT "Opinion_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "LookShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LookShare" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Opinion" ENABLE ROW LEVEL SECURITY;
