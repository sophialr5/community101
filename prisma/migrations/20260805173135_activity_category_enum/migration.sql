-- CreateEnum
CREATE TYPE "ActivityCategory" AS ENUM ('FITNESS', 'OUTDOORS', 'ARTS_CULTURE', 'SOCIAL', 'OTHER');

-- Manual migration, not Prisma's naive diff: category was freeform text, converting
-- straight to a required enum with no mapping would fail on existing rows. Map known
-- values, default anything unrecognized to OTHER rather than fail the migration.
ALTER TABLE "Activity" ADD COLUMN "category_new" "ActivityCategory";

UPDATE "Activity" SET "category_new" = CASE
  WHEN lower("category") IN ('running', 'cycling', 'climbing', 'pickup sports', 'hiking', 'yoga', 'fitness') THEN 'FITNESS'::"ActivityCategory"
  WHEN lower("category") IN ('outdoors', 'outdoor') THEN 'OUTDOORS'::"ActivityCategory"
  WHEN lower("category") IN ('arts', 'arts_culture', 'arts & culture', 'culture') THEN 'ARTS_CULTURE'::"ActivityCategory"
  WHEN lower("category") IN ('social', 'party') THEN 'SOCIAL'::"ActivityCategory"
  ELSE 'OTHER'::"ActivityCategory"
END;

ALTER TABLE "Activity" DROP COLUMN "category";
ALTER TABLE "Activity" RENAME COLUMN "category_new" TO "category";
ALTER TABLE "Activity" ALTER COLUMN "category" SET NOT NULL;
