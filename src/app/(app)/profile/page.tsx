import Image from "next/image";
import Link from "next/link";
import { requirePageSessionAndCommunity } from "@/lib/page-session";
import { getUpcomingAttendanceForUser } from "@/lib/data/users";
import { getProfileForUser } from "@/lib/data/profile";
import { ProfileEditor } from "@/components/profile-editor";
import { signOut } from "@/auth";

export default async function ProfilePage() {
  const { user, userId } = await requirePageSessionAndCommunity();
  const [upcoming, profile] = await Promise.all([
    getUpcomingAttendanceForUser(userId),
    getProfileForUser(userId),
  ]);

  return (
    <div className="flex flex-col gap-6 px-4 py-5">
      <div className="flex items-center gap-3">
        {user.image && (
          <Image
            src={user.image}
            alt=""
            width={48}
            height={48}
            className="rounded-full border border-border"
          />
        )}
        <div>
          <p className="font-medium">{user.name}</p>
          <p className="text-sm text-muted-foreground">{user.email}</p>
        </div>
      </div>

      <ProfileEditor
        initialInterests={profile.interestedCategories}
        initialUnavailableDays={profile.availability.filter((a) => !a.isOpen).map((a) => a.dayOfWeek)}
      />

      <div>
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Upcoming</h2>
        {upcoming.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Nothing marked yet — mark yourself &quot;in&quot; on an Activity.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {upcoming.map((a) => (
              <li key={a.id} className="text-sm">
                <Link href={`/occurrences/${a.occurrenceId}`} className="font-medium">
                  {a.occurrence.activity.title}
                </Link>{" "}
                <span className="text-muted-foreground">{formatDateTime(a.occurrence.startsAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/" });
        }}
      >
        <button type="submit" className="text-sm text-destructive underline underline-offset-2">
          Sign out
        </button>
      </form>
    </div>
  );
}

// Explicit locale for consistency with the Client Components' formatting — this one's
// a Server Component so it isn't actually hydration-sensitive, but matching keeps
// behavior consistent regardless of where a future refactor moves this.
function formatDateTime(value: Date | string): string {
  return new Date(value).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
