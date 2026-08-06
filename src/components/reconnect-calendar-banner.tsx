import { signIn } from "@/auth";

// architecture.md "Retry & reconnect" — shown when the nightly cron's retry sweep left
// at least one Attendance calendar_sync_status = FAILED (the common cause is a
// revoked/expired refresh token, which a plain retry can't fix). Re-running Google
// sign-in is the actual fix: the provider is configured with prompt: "consent" (see
// src/auth.ts), so this forces a fresh consent screen and a new refresh_token, which
// the existing events.signIn hook persists onto the same Account row — no separate
// "reconnect" auth flow needed, this is the same sign-in path with the same effect.
export function ReconnectCalendarBanner() {
  return (
    <div className="flex items-center justify-between gap-3 bg-accent px-4 py-2.5 text-sm text-accent-foreground">
      <span>Some calendar events couldn&apos;t sync — your Google Calendar access may need reconnecting.</span>
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/activities" });
        }}
      >
        <button type="submit" className="whitespace-nowrap font-medium underline underline-offset-2">
          Reconnect
        </button>
      </form>
    </div>
  );
}
