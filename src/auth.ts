import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";

// Calendar consent happens at signup, not deferred (architecture.md Decision log) —
// the calendar.events scope is requested in the same OAuth screen as sign-in.
// access_type "offline" + prompt "consent" are both required or Google only issues
// a refresh_token on the very first consent, silently breaking calendar writes later.
export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [
    Google({
      // Auth.js's env-var auto-detection expects AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET;
      // architecture.md specifies GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET, so both are
      // passed explicitly rather than relying on the naming convention.
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          scope: "openid email profile https://www.googleapis.com/auth/calendar.events",
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],
  session: { strategy: "database" },
  callbacks: {
    // Calendar access is the whole point of this app (architecture.md Decision log:
    // "someone can't browse the app without first agreeing to calendar write access").
    // Google can silently drop a requested scope (misconfigured consent screen, API not
    // enabled, etc.) while still letting sign-in otherwise succeed — reject that case
    // loudly instead of leaving someone signed in with a broken core loop.
    async signIn({ account }) {
      if (account?.provider === "google") {
        const grantedScope = account.scope ?? "";
        if (!grantedScope.includes("https://www.googleapis.com/auth/calendar.events")) {
          return false;
        }
      }
      return true;
    },
    // Database sessions don't include the adapter User's id by default — Route
    // Handlers need it for every authorization check (requireCommunityMembership,
    // requireOrganizer both take a userId).
    async session({ session, user }) {
      if (session.user) session.user.id = user.id;
      return session;
    },
  },
  events: {
    // @auth/prisma-adapter's linkAccount only ever *creates* an Account row (see
    // node_modules/@auth/prisma-adapter/index.js) — on every subsequent sign-in for an
    // already-linked account, the adapter never touches the row again, so tokens/scope
    // silently go stale. Explicitly refresh them on every sign-in instead. Google only
    // returns a refresh_token when it's actually issuing a new one (e.g. prompt=consent),
    // so an absent one here means "unchanged," not "revoked" — never overwrite with null.
    async signIn({ account }) {
      if (account?.provider === "google" && account.providerAccountId) {
        await prisma.account.update({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
          data: {
            access_token: account.access_token,
            ...(account.refresh_token ? { refresh_token: account.refresh_token } : {}),
            expires_at: account.expires_at,
            scope: account.scope,
            token_type: account.token_type,
            id_token: account.id_token,
          },
        });
      }
    },
  },
});
