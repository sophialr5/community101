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
});
