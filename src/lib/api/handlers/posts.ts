import { prisma } from "@/lib/prisma";
import { requireCommunityMembership } from "@/lib/authorization";
import type { CreatePostInput } from "@/lib/api/schemas";

// POST /api/posts — manual "anyone want to..." posts (mvp-spec §4). Went through a
// Route Handler, not a Server Action, per architecture.md's Decision log ("All
// mutations and polling reads go through typed Route Handlers, not Server Actions") —
// this endpoint didn't exist yet when Phase 6 built the rest of the API contract.
export async function createPost(userId: string, input: CreatePostInput) {
  await requireCommunityMembership(userId, input.communityId);

  return prisma.post.create({
    data: {
      userId,
      communityId: input.communityId,
      body: input.body,
      occurrenceId: input.occurrenceId,
    },
  });
}
