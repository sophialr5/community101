import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { listFeed } from "@/lib/api/handlers/feed";
import { ForbiddenError } from "@/lib/errors";

describe("listFeed", () => {
  it("returns the feed for a member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const { items } = await listFeed(member.id, { communityId: community.id });
    expect(items.length).toBeGreaterThan(0);
  });

  it("rejects a non-member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(listFeed(outsider.id, { communityId: community.id })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
