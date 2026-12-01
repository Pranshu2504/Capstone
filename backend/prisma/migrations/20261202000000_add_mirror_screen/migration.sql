-- CreateTable
CREATE TABLE "MirrorScreen" (
    "screenId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MirrorScreen_pkey" PRIMARY KEY ("screenId")
);

-- CreateIndex
CREATE INDEX "MirrorScreen_userId_idx" ON "MirrorScreen"("userId");

-- AddForeignKey
ALTER TABLE "MirrorScreen" ADD CONSTRAINT "MirrorScreen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
