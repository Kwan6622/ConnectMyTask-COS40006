-- Client feedback round: provider cancellation, assign reminders, in-app chat,
-- phone sharing by consent, one job at a time and schedule planning.
-- Additive only: new nullable columns, a defaulted counter and two new tables.

-- Time planning: the job's expected length and the provider's planned start.
ALTER TABLE "TASKS" ADD COLUMN "estimatedHours" DOUBLE PRECISION;
ALTER TABLE "TASKS" ADD COLUMN "scheduledStartAt" TIMESTAMP(3);
ALTER TABLE "TASKS" ADD COLUMN "assignReminderStage" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BIDS" ADD COLUMN "proposedStartAt" TIMESTAMP(3);
ALTER TABLE "BIDS" ADD COLUMN "estimatedHours" DOUBLE PRECISION;

-- In-app chat per task.
CREATE TABLE "TASK_MESSAGES" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "senderId" INTEGER NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TASK_MESSAGES_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TASK_MESSAGES_taskId_createdAt_idx" ON "TASK_MESSAGES"("taskId", "createdAt");
ALTER TABLE "TASK_MESSAGES" ADD CONSTRAINT "TASK_MESSAGES_taskId_fkey"
    FOREIGN KEY ("taskId") REFERENCES "TASKS"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TASK_MESSAGES" ADD CONSTRAINT "TASK_MESSAGES_senderId_fkey"
    FOREIGN KEY ("senderId") REFERENCES "USERS"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Phone number shown to the other side only after this consent.
CREATE TABLE "TASK_CONTACT_SHARES" (
    "taskId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TASK_CONTACT_SHARES_pkey" PRIMARY KEY ("taskId", "userId")
);
ALTER TABLE "TASK_CONTACT_SHARES" ADD CONSTRAINT "TASK_CONTACT_SHARES_taskId_fkey"
    FOREIGN KEY ("taskId") REFERENCES "TASKS"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TASK_CONTACT_SHARES" ADD CONSTRAINT "TASK_CONTACT_SHARES_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "USERS"("id") ON DELETE CASCADE ON UPDATE CASCADE;
