import { requirePageSessionAndCommunity } from "@/lib/page-session";
import { getActivitiesForCommunity } from "@/lib/data/activities";
import { ActivitiesList } from "@/components/activities-list";

function defaultTwoWeeksOut(): Date {
  const to = new Date();
  to.setUTCDate(to.getUTCDate() + 14);
  return to;
}

export default async function ActivitiesPage() {
  const { userId, community } = await requirePageSessionAndCommunity();

  const activities = await getActivitiesForCommunity(
    community.id,
    { from: new Date(), to: defaultTwoWeeksOut() },
    userId
  );

  return (
    <div className="flex flex-col">
      <h1 className="px-4 pt-5 pb-1 text-xl font-medium tracking-tight">Activities</h1>
      <ActivitiesList communityId={community.id} initialData={activities} />
    </div>
  );
}
