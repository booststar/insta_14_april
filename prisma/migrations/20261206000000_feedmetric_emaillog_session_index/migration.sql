-- Brings the migration history in line with the live schema.
--
-- FeedMetric and EmailLog were created with `prisma db push` and never
-- captured as a migration, so `prisma migrate deploy` on a fresh database
-- would not create them. This migration closes that gap and adds the new
-- Session(shop) index.
--
-- Every statement is idempotent (IF NOT EXISTS). Production and existing dev
-- databases already have the two tables from db push, so this must be safe to
-- apply on top of them as well as on an empty database.

-- CreateTable
CREATE TABLE IF NOT EXISTS "FeedMetric" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeedMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailLog" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "emailType" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "messageId" TEXT,
    "error" TEXT,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "openedAt" TIMESTAMP(3),
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "clickedAt" TIMESTAMP(3),
    "lastClickedUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FeedMetric_shop_date_key" ON "FeedMetric"("shop", "date");
CREATE INDEX IF NOT EXISTS "FeedMetric_shop_idx" ON "FeedMetric"("shop");
CREATE INDEX IF NOT EXISTS "FeedMetric_date_idx" ON "FeedMetric"("date");

CREATE INDEX IF NOT EXISTS "EmailLog_shop_idx" ON "EmailLog"("shop");
CREATE INDEX IF NOT EXISTS "EmailLog_emailType_idx" ON "EmailLog"("emailType");
CREATE INDEX IF NOT EXISTS "EmailLog_status_idx" ON "EmailLog"("status");
CREATE INDEX IF NOT EXISTS "EmailLog_createdAt_idx" ON "EmailLog"("createdAt");

-- CreateIndex: Session lookups by shop were a full table scan.
CREATE INDEX IF NOT EXISTS "Session_shop_idx" ON "Session"("shop");
