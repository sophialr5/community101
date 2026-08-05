// Imports from generated/prisma/enums (not .../client) deliberately — enums.ts is a
// plain, dependency-free file safe to bundle into a Client Component; the client.ts
// barrel also pulls in the full PrismaClient runtime, which isn't meant for the browser.
import { ActivityCategory } from "@/generated/prisma/enums";

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  FITNESS: "Fitness",
  OUTDOORS: "Outdoors",
  ARTS_CULTURE: "Arts & Culture",
  SOCIAL: "Social",
  OTHER: "Other",
};

export const ACTIVITY_CATEGORIES = Object.keys(ACTIVITY_CATEGORY_LABELS) as ActivityCategory[];
