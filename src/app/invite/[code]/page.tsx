import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { prisma } from "@/lib/prisma";

// Explicit "join" confirmation screen, not silent auto-join — resolved in
// architecture.md's Open technical decisions during this phase's build.
export default async function InvitePage(props: PageProps<"/invite/[code]">) {
  const { code } = await props.params;

  const community = await prisma.community.findUnique({ where: { inviteCode: code } });

  if (!community) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <h1 className="text-xl font-medium tracking-tight">Invite link not found</h1>
        <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
          This invite link doesn&apos;t match a group. Double check the link with whoever sent it.
        </p>
      </main>
    );
  }

  const session = await auth();

  if (!session?.user?.id) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-8 bg-background px-6 text-center">
        <div className="flex flex-col gap-3">
          <h1 className="text-xl font-medium tracking-tight">Join {community.name}</h1>
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            Sign in with Google first — you&apos;ll come right back here to join.
          </p>
        </div>
        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: `/invite/${code}` });
          }}
        >
          <button type="submit" className="rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground">
            Sign in with Google
          </button>
        </form>
      </main>
    );
  }

  const existingMembership = await prisma.membership.findUnique({
    where: { userId_communityId: { userId: session.user.id, communityId: community.id } },
  });

  if (existingMembership) {
    redirect("/activities");
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 bg-background px-6 text-center">
      <div className="flex flex-col gap-3">
        <h1 className="text-xl font-medium tracking-tight">Join {community.name}?</h1>
        <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
          You&apos;ll be able to see what everyone&apos;s up to and mark yourself in for anything you want to join.
        </p>
      </div>
      <form
        action={async () => {
          "use server";
          const currentSession = await auth();
          if (!currentSession?.user?.id) return;
          await prisma.membership.create({
            data: { userId: currentSession.user.id, communityId: community.id },
          });
          redirect("/activities");
        }}
      >
        <button type="submit" className="rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground">
          Join {community.name}
        </button>
      </form>
    </main>
  );
}
