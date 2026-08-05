import { prisma } from "@/lib/prisma";
import { requireCommunityMembership, requireOrganizer } from "@/lib/authorization";
import { getActivitiesForCommunity } from "@/lib/data/activities";
import type { ActivitiesQueryInput, PatchActivityInput } from "@/lib/api/schemas";

// GET /api/activities
export async function listActivities(userId: string, query: ActivitiesQueryInput) {
  await requireCommunityMembership(userId, query.communityId);

  const from = query.from ? new Date(query.from) : new Date();
  const to = query.to ? new Date(query.to) : defaultTwoWeeksOut();

  return getActivitiesForCommunity(query.communityId, { from, to }, userId);
}

function defaultTwoWeeksOut(): Date {
  const to = new Date();
  to.setUTCDate(to.getUTCDate() + 14);
  return to;
}

// PATCH /api/activities/:id — gated by requireOrganizer.
export async function patchActivity(userId: string, activityId: string, patch: PatchActivityInput) {
  await requireOrganizer(userId, activityId);
  return prisma.activity.update({ where: { id: activityId }, data: patch });
}
