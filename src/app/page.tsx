import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { getCurrentUserCommunity } from "@/lib/data/community";

export default async function Home() {
  const session = await auth();

  if (!session?.user?.id) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-8 bg-background px-6 text-center">
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-medium tracking-tight">Community</h1>
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            See who&apos;s in for this week&apos;s run, game, or meetup — and get it on your calendar.
          </p>
        </div>
        <form
          action={async () => {
            "use server";
            await signIn("google");
          }}
        >
          <button
            type="submit"
            className="rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground"
          >
            Sign in with Google
          </button>
        </form>
      </main>
    );
  }

  const community = await getCurrentUserCommunity(session.user.id);

  if (!community) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <h1 className="text-xl font-medium tracking-tight">You&apos;re signed in, but not in a group yet</h1>
        <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
          Ask whoever invited you for their invite link to join their community.
        </p>
      </main>
    );
  }

  redirect("/activities");
}
