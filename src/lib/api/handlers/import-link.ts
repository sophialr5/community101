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
//
// organizerId is set to the importing user on create only — re-pasting the same link
// (e.g. the organizer fixing a typo in the source page) doesn't reassign ownership.
// Unlike Eventbrite-sourced activities (no real app user "organizes" those),
// a paste-link import always has one: whoever pasted it, so they can edit/cancel it
// afterward instead of it being permanently unowned.
export async function upsertActivityFromMetadata(
  communityId: string,
  organizerId: string,
  canonicalUrl: string,
  metadata: ParsedEventMetadata
) {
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
      organizerId,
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

  return upsertActivityFromMetadata(input.communityId, userId, canonicalUrl, metadata);
}
