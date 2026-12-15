-- CreateEnum
CREATE TYPE "SessionRecurrence" AS ENUM ('NONE', 'WEEKLY');

-- CreateTable
CREATE TABLE "CoachSession" (
    "id" TEXT NOT NULL,
    "coachId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "recurrence" "SessionRecurrence" NOT NULL DEFAULT 'NONE',
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "timeZone" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "googleCalendarId" TEXT,
    "googleEventId" TEXT,
    "googleSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoachSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionAttendee" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionAttendee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionException" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "originalDate" DATE NOT NULL,
    "isCancelled" BOOLEAN NOT NULL DEFAULT false,
    "overrideDate" DATE,
    "overrideMinute" INTEGER,
    "overrideDuration" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoachSession_coachId_startDate_idx" ON "CoachSession"("coachId", "startDate");

-- CreateIndex
CREATE INDEX "SessionAttendee_clientId_idx" ON "SessionAttendee"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionAttendee_sessionId_clientId_key" ON "SessionAttendee"("sessionId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionException_sessionId_originalDate_key" ON "SessionException"("sessionId", "originalDate");

-- AddForeignKey
ALTER TABLE "CoachSession" ADD CONSTRAINT "CoachSession_coachId_fkey" FOREIGN KEY ("coachId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendee" ADD CONSTRAINT "SessionAttendee_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "CoachSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAttendee" ADD CONSTRAINT "SessionAttendee_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionException" ADD CONSTRAINT "SessionException_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "CoachSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Copy every booked call into a one-off session with one attendee, before the
-- old table goes. The rows were booked in IST, so the date and the minute of
-- the day are read at +05:30. Ids carry over: older coach builds still cancel
-- by them through /v1/coach/calls.
INSERT INTO "CoachSession" ("id", "coachId", "title", "recurrence", "daysOfWeek", "startDate", "startMinute", "durationMinutes", "timeZone", "createdAt", "updatedAt")
SELECT
    "id",
    "coachId",
    'Call',
    'NONE',
    ARRAY[]::INTEGER[],
    ("startsAt" + INTERVAL '5 hours 30 minutes')::DATE,
    (EXTRACT(HOUR FROM "startsAt" + INTERVAL '5 hours 30 minutes') * 60
        + EXTRACT(MINUTE FROM "startsAt" + INTERVAL '5 hours 30 minutes'))::INTEGER,
    "durationMinutes",
    'Asia/Kolkata',
    "createdAt",
    CURRENT_TIMESTAMP
FROM "ScheduledCall";

INSERT INTO "SessionAttendee" ("id", "sessionId", "clientId", "createdAt")
SELECT "id", "id", "clientId", "createdAt"
FROM "ScheduledCall";

-- DropForeignKey
ALTER TABLE "ScheduledCall" DROP CONSTRAINT "ScheduledCall_clientId_fkey";

-- DropForeignKey
ALTER TABLE "ScheduledCall" DROP CONSTRAINT "ScheduledCall_coachId_fkey";

-- DropTable
DROP TABLE "ScheduledCall";
