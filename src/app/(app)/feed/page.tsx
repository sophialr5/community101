import { requirePageSessionAndCommunity } from "@/lib/page-session";
import { getFeedForCommunity } from "@/lib/data/feed";
import { FeedSection } from "@/components/feed-section";

export default async function FeedPage() {
  const { community } = await requirePageSessionAndCommunity();
  const feed = await getFeedForCommunity(community.id, { limit: 20 });

  return (
    <div className="flex flex-col">
      <h1 className="px-4 pt-4 text-lg font-semibold">Feed</h1>
      <FeedSection communityId={community.id} initialData={feed} />
    </div>
  );
}
