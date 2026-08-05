import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getCurrentUserCommunity } from "@/lib/data/community";

// Server Component pages under src/app/(app)/ all need the same guard the layout
// already runs — a little duplicated work per request (layout + page each check),
// acceptable at pilot scale rather than reaching for React's cache() to dedupe it.
export async function requirePageSessionAndCommunity() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const community = await getCurrentUserCommunity(session.user.id);
  if (!community) redirect("/");

  return { userId: session.user.id, user: session.user, community };
}
