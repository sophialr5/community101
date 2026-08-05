import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getCurrentUserCommunity, getCommunityMembers } from "@/lib/data/community";

describe("getCurrentUserCommunity", () => {
  it("returns the community a member belongs to", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const community = await getCurrentUserCommunity(member.id);
    expect(community?.inviteCode).toBe("pilot-community");
  });

  it("returns null for a user with no membership", async () => {
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });
    const community = await getCurrentUserCommunity(outsider.id);
    expect(community).toBeNull();
  });
});

describe("getCommunityMembers", () => {
  it("includes the organizer and member but not the outsider, using the safe user projection", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const members = await getCommunityMembers(community.id);
    const names = members.map((m) => m.user.name);

    expect(names).toContain("Organizer Test User");
    expect(names).toContain("Member Test User");
    expect(names).not.toContain("Outsider Test User");
    expect(members[0].user).not.toHaveProperty("email");
  });
});
