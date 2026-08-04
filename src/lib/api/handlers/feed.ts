import { requireCommunityMembership } from "@/lib/authorization";
import { getFeedForCommunity } from "@/lib/data/feed";
import type { FeedQueryInput } from "@/lib/api/schemas";

// GET /api/feed
export async function listFeed(userId: string, query: FeedQueryInput) {
  await requireCommunityMembership(userId, query.communityId);
  return getFeedForCommunity(query.communityId, { cursor: query.cursor, limit: query.limit });
}
