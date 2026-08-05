import { prisma } from "@/lib/prisma";
import { requireCommunityMembership } from "@/lib/authorization";
import { fetchUrlSafely } from "@/lib/link-import/url-safety";
import { parseEventMetadata, type ParsedEventMetadata } from "@/lib/link-import/parse-event-metadata";
import { UnprocessableError } from "@/lib/errors";
import type { ImportLinkInput } from "@/lib/api/schemas";

// Split from importActivityFromLink so the DB upsert logic is testable without a real
// network fetch — same "thin glue vs. testable logic" split used in Phase 5/6.
// externalId = the canonicalized URL, so pasting the same link twice updates the same
// Activity instead of duplicating it.
export async function upsertActivityFromMetadata(communityId: string, canonicalUrl: string, metadata: ParsedEventMetadata) {
  if (!metadata.startDate) {
    throw new UnprocessableError("Couldn't find a date for this event on that page — try a different link");
  }

  const date = new Date(metadata.startDate);
  date.setUTCHours(0, 0, 0, 0);

  const activity = await prisma.activity.upsert({
    where: { externalId: canonicalUrl },
    update: {
      title: metadata.title,
      location: metadata.location ?? "See link for details",
    },
    create: {
      communityId,
      externalId: canonicalUrl,
      title: metadata.title,
      category: "OTHER", // no way to detect the real category from a page's metadata
      location: metadata.location ?? "See link for details",
      recurrence: "ONE_OFF",
      source: "IMPORTED_LINK",
    },
  });

  await prisma.occurrence.upsert({
    where: { activityId_date: { activityId: activity.id, date } },
    update: { startsAt: metadata.startDate },
    create: { activityId: activity.id, date, startsAt: metadata.startDate },
  });

  return activity;
}

// POST /api/activities/import-link — architecture.md "External event import".
export async function importActivityFromLink(userId: string, input: ImportLinkInput) {
  await requireCommunityMembership(userId, input.communityId);

  const html = await fetchUrlSafely(input.url);
  const metadata = parseEventMetadata(html);
  const canonicalUrl = new URL(input.url).toString();

  return upsertActivityFromMetadata(input.communityId, canonicalUrl, metadata);
}
