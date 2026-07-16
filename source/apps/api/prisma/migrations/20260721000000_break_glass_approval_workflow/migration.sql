-- Break-glass access is requested by one authenticated platform operator and
-- activated only after a second, independent authenticated operator approves.
ALTER TABLE "break_glass_sessions"
  ALTER COLUMN "second_approved_by" DROP NOT NULL,
  ALTER COLUMN "status" SET DEFAULT 'PENDING_APPROVAL',
  ALTER COLUMN "started_at" DROP DEFAULT,
  ALTER COLUMN "started_at" DROP NOT NULL,
  ALTER COLUMN "expires_at" DROP NOT NULL;
