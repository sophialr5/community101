import { z } from "zod";

// One source of truth per architecture.md API contract — the inferred TS type is
// exported for apiClient (client-side) to import, so client and server never drift.

export const createAttendanceSchema = z.object({
  occurrenceId: z.string().min(1),
});
export type CreateAttendanceInput = z.infer<typeof createAttendanceSchema>;

export const patchActivitySchema = z.object({
  title: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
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
