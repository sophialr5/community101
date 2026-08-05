import { prisma } from "@/lib/prisma";
import { PUBLIC_USER_SELECT } from "@/lib/data/public-user-select";

// Single community per user for the MVP pilot (mvp-spec §4: "Single community = the
// pilot friend group") — the first Membership found is the only one that exists.
export function getCurrentUserCommunity(userId: string) {
  return prisma.membership
    .findFirst({ where: { userId }, include: { community: true } })
    .then((membership) => membership?.community ?? null);
}

// Group tab Server Component.
export function getCommunityMembers(communityId: string) {
  return prisma.membership.findMany({
    where: { communityId },
    include: { user: { select: PUBLIC_USER_SELECT } },
    orderBy: { joinedAt: "asc" },
  });
}
