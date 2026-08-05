import { z } from "zod";
import { ActivityCategory } from "@/generated/prisma/client";
import { DATE_RANGE_PRESETS, TIME_OF_DAY_BUCKETS } from "@/lib/data/activity-filters";

// One source of truth per architecture.md API contract — the inferred TS type is
// exported for apiClient (client-side) to import, so client and server never drift.

// Derived from the Prisma enum, not a separately maintained string list — adding a
// category means editing schema.prisma once, not here too.
const activityCategorySchema = z.nativeEnum(ActivityCategory);

export const createAttendanceSchema = z.object({
  occurrenceId: z.string().min(1),
});
export type CreateAttendanceInput = z.infer<typeof createAttendanceSchema>;

export const patchActivitySchema = z.object({
  title: z.string().min(1).optional(),
  category: activityCategorySchema.optional(),
  location: z.string().min(1).optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
});
export type PatchActivityInput = z.infer<typeof patchActivitySchema>;

export const patchOccurrenceSchema = z.object({
  status: z.enum(["SCHEDULED", "CANCELLED"]).optional(),
  locationOverride: z.string().min(1).optional(),
  startsAt: z.string().datetime().optional(),
});
export type PatchOccurrenceInput = z.infer<typeof patchOccurrenceSchema>;

export const activitiesQuerySchema = z.object({
  communityId: z.string().min(1),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  // Additive filters — see activity-filters.ts's header comment for how to add more.
  category: activityCategorySchema.optional(),
  dateRange: z.enum(DATE_RANGE_PRESETS).optional(),
  timeOfDay: z.enum(TIME_OF_DAY_BUCKETS).optional(),
});
export type ActivitiesQueryInput = z.infer<typeof activitiesQuerySchema>;

export const feedQuerySchema = z.object({
  communityId: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type FeedQueryInput = z.infer<typeof feedQuerySchema>;

export const createPostSchema = z.object({
  communityId: z.string().min(1),
  body: z.string().min(1).max(2000),
  occurrenceId: z.string().min(1).optional(),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const importLinkSchema = z.object({
  communityId: z.string().min(1),
  url: z.string().url(),
});
export type ImportLinkInput = z.infer<typeof importLinkSchema>;
