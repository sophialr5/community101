import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getCurrentUserCommunity } from "@/lib/data/community";
import { hasFailedCalendarSync } from "@/lib/data/attendance";
import { NavBar } from "@/components/nav-bar";
import { ReconnectCalendarBanner } from "@/components/reconnect-calendar-banner";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const [community, needsReconnect] = await Promise.all([
    getCurrentUserCommunity(session.user.id),
    hasFailedCalendarSync(session.user.id),
  ]);
  if (!community) redirect("/");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {needsReconnect && <ReconnectCalendarBanner />}
      <main className="flex flex-1 flex-col overflow-y-auto pb-4">{children}</main>
      <NavBar />
    </div>
  );
}
