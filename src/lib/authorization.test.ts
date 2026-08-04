import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { requireCommunityMembership, requireOrganizer } from "@/lib/authorization";
import { ForbiddenError } from "@/lib/errors";

// Exercises the four cases architecture.md's Authorization section calls for:
// a member, a non-member, the organizer, and a non-organizer — against the real
// seeded fixtures (prisma/seed.ts), not mocks.
describe("requireCommunityMembership", () => {
  it("allows a member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    await expect(requireCommunityMembership(member.id, community.id)).resolves.toBeTruthy();
  });

  it("rejects a non-member with a 403 ForbiddenError", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(requireCommunityMembership(outsider.id, community.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("requireOrganizer", () => {
  it("allows the organizer", async () => {
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });
    const activity = await prisma.activity.findFirstOrThrow({ where: { title: "Thursday Morning Run Club" } });

    await expect(requireOrganizer(organizer.id, activity.id)).resolves.toBeTruthy();
  });

  it("rejects a non-organizer member with a 403 ForbiddenError", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const activity = await prisma.activity.findFirstOrThrow({ where: { title: "Thursday Morning Run Club" } });

    await expect(requireOrganizer(member.id, activity.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
