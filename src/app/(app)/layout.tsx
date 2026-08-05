import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getCurrentUserCommunity } from "@/lib/data/community";
import { NavBar } from "@/components/nav-bar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const community = await getCurrentUserCommunity(session.user.id);
  if (!community) redirect("/");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="flex flex-1 flex-col overflow-y-auto pb-4">{children}</main>
      <NavBar />
    </div>
  );
}
