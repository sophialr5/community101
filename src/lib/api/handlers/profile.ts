import { prisma } from "@/lib/prisma";
import { getProfileForUser } from "@/lib/data/profile";
import type { PatchProfileInput } from "@/lib/api/schemas";

// GET /api/profile
export function getProfile(userId: string) {
  return getProfileForUser(userId);
}

// PATCH /api/profile — both fields optional/independent (see schemas.ts).
// `availability` upserts only the days included in the input, keyed on the
// @@unique([userId, dayOfWeek]) constraint — a day with no row is "available" by
// default (the Activities tab's soft-signal dimming only fires on an explicit
// isOpen: false row, see activity-filters.ts / activities.ts).
export async function patchProfile(userId: string, input: PatchProfileInput) {
  if (input.interestedCategories) {
    await prisma.user.update({
      where: { id: userId },
      data: { interestedCategories: input.interestedCategories },
    });
  }

  if (input.availability) {
    await Promise.all(
      input.availability.map((day) =>
        prisma.availability.upsert({
          where: { userId_dayOfWeek: { userId, dayOfWeek: day.dayOfWeek } },
          update: { isOpen: day.isOpen },
          create: { userId, dayOfWeek: day.dayOfWeek, isOpen: day.isOpen },
        })
      )
    );
  }

  return getProfileForUser(userId);
}
