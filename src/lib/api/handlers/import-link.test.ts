import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { upsertActivityFromMetadata, importActivityFromLink } from "@/lib/api/handlers/import-link";
import { ForbiddenError, UnprocessableError } from "@/lib/errors";

// upsertActivityFromMetadata takes already-parsed metadata — no real network fetch
// involved, so this is fully isolated and fast, unlike importActivityFromLink itself
// (which fetches a real URL and isn't run automatically; see url-safety.test.ts and
// parse-event-metadata.test.ts for what actually is covered on that path).
describe("upsertActivityFromMetadata", () => {
  const testUrl = "https://example.com/test-event-import";

  afterEach(async () => {
    await prisma.activity.deleteMany({ where: { externalId: testUrl } }); // cascades occurrences
  });

  it("throws UnprocessableError when no startDate was parsed", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    await expect(
      upsertActivityFromMetadata(community.id, member.id, testUrl, {
        title: "No Date Event",
        location: null,
        startDate: null,
        imageUrl: null,
      })
    ).rejects.toBeInstanceOf(UnprocessableError);
  });

  it("creates a ONE_OFF, IMPORTED_LINK Activity with an Occurrence, organized by the importer", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const startDate = new Date("2026-09-15T18:00:00Z");

    const activity = await upsertActivityFromMetadata(community.id, member.id, testUrl, {
      title: "Test Imported Event",
      location: "123 Test St",
      startDate,
      imageUrl: null,
    });

    expect(activity.title).toBe("Test Imported Event");
    expect(activity.source).toBe("IMPORTED_LINK");
    expect(activity.recurrence).toBe("ONE_OFF");
    expect(activity.organizerId).toBe(member.id);
    expect(activity.externalId).toBe(testUrl);

    const occurrence = await prisma.occurrence.findFirstOrThrow({ where: { activityId: activity.id } });
    expect(occurrence.startsAt.toISOString()).toBe(startDate.toISOString());
  });

  it("upserts on repeat import of the same URL instead of duplicating, without reassigning the organizer", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const startDate = new Date("2026-09-15T18:00:00Z");

    await upsertActivityFromMetadata(community.id, member.id, testUrl, {
      title: "Original Title",
      location: null,
      startDate,
      imageUrl: null,
    });
    // A different user re-pasting the same link updates the content but shouldn't steal
    // ownership from whoever originally imported it.
    const second = await upsertActivityFromMetadata(community.id, organizer.id, testUrl, {
      title: "Updated Title",
      location: null,
      startDate,
      imageUrl: null,
    });

    const matching = await prisma.activity.findMany({ where: { externalId: testUrl } });
    expect(matching.length).toBe(1);
    expect(second.title).toBe("Updated Title");
    expect(second.organizerId).toBe(member.id);
  });
});

describe("importActivityFromLink", () => {
  it("rejects a non-member before ever fetching the URL", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(
      importActivityFromLink(outsider.id, { communityId: community.id, url: "https://example.com/whatever" })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
