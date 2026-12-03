CREATE TABLE "Reminder" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "time" TEXT NOT NULL,
  "timezone" TEXT NOT NULL,
  "lastSent" TEXT,
  CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Reminder_endpoint_key" ON "Reminder"("endpoint");
CREATE INDEX "Reminder_userId_idx" ON "Reminder"("userId");
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ServerSecret" (
  "name" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  CONSTRAINT "ServerSecret_pkey" PRIMARY KEY ("name")
);
-- Not readable through Supabase's public API.
ALTER TABLE "Reminder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServerSecret" ENABLE ROW LEVEL SECURITY;
