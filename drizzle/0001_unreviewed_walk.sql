ALTER TABLE "walks" ADD COLUMN "unreviewed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "walks" SET "unreviewed" = true WHERE "summary" = 'Unreviewed walk: photo analysis failed';
