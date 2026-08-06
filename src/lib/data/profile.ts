import { prisma } from "@/lib/prisma";

// Profile tab Server Component + PATCH /api/profile. A user only ever reads/writes
// their own profile (userId comes from the session, never a path param), so there's no
// separate authorization check to make here beyond "signed in."
export function getProfileForUser(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { interestedCategories: true, availability: { orderBy: { dayOfWeek: "asc" } } },
  });
}
