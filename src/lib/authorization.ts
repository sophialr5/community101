import { prisma } from "@/lib/prisma";
import { ForbiddenError } from "@/lib/errors";

// Called at the top of every Route Handler that touches Activity, Occurrence,
// Attendance, or Post data — before any query runs (architecture.md Authorization).
export async function requireCommunityMembership(userId: string, communityId: string) {
  const membership = await prisma.membership.findUnique({
    where: { userId_communityId: { userId, communityId } },
  });
  if (!membership) {
    throw new ForbiddenError("Not a member of this community");
  }
  return membership;
}

// Gates the organizer-only edit/cancel actions — never trust a client-side
// "am I the organizer" check alone (architecture.md Mutation layer).
export async function requireOrganizer(userId: string, activityId: string) {
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
  });
  if (!activity || activity.organizerId !== userId) {
    throw new ForbiddenError("Not the organizer of this activity");
  }
  return activity;
}
