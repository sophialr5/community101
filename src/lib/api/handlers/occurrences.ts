import { prisma } from "@/lib/prisma";
import { requireCommunityMembership, requireOrganizer } from "@/lib/authorization";
import { getOccurrenceWithAttendance } from "@/lib/data/occurrences";
import { NotFoundError } from "@/lib/errors";
import type { PatchOccurrenceInput } from "@/lib/api/schemas";

// GET /api/occurrences/:id
export async function getOccurrence(userId: string, occurrenceId: string) {
  const occurrence = await prisma.occurrence.findUnique({
    where: { id: occurrenceId },
    include: { activity: true },
  });
  if (!occurrence) throw new NotFoundError("Occurrence not found");

  await requireCommunityMembership(userId, occurrence.activity.communityId);

  return getOccurrenceWithAttendance(occurrenceId);
}

// PATCH /api/occurrences/:id — gated by requireOrganizer; includes setting
// status = CANCELLED (a single-week rain cancellation, per mvp-spec).
export async function patchOccurrence(userId: string, occurrenceId: string, patch: PatchOccurrenceInput) {
  const occurrence = await prisma.occurrence.findUnique({ where: { id: occurrenceId } });
  if (!occurrence) throw new NotFoundError("Occurrence not found");

  await requireOrganizer(userId, occurrence.activityId);

  return prisma.occurrence.update({
    where: { id: occurrenceId },
    data: {
      ...(patch.status !== undefined && { status: patch.status }),
      ...(patch.locationOverride !== undefined && { locationOverride: patch.locationOverride }),
      ...(patch.startsAt !== undefined && { startsAt: new Date(patch.startsAt) }),
    },
  });
}
