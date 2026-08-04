import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getFeedForCommunity } from "@/lib/data/feed";

describe("getFeedForCommunity", () => {
  it("merges Post and Attendance entries in reverse-chronological order", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });

    const { items } = await getFeedForCommunity(community.id, { limit: 20 });

    expect(items.some((i) => i.type === "post")).toBe(true);
    expect(items.some((i) => i.type === "attendance")).toBe(true);
    for (let i = 1; i < items.length; i++) {
      expect(items[i - 1].createdAt.getTime()).toBeGreaterThanOrEqual(items[i].createdAt.getTime());
    }
  });

  it("bounds the page to the requested limit", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });

    const { items } = await getFeedForCommunity(community.id, { limit: 1 });

    expect(items.length).toBe(1);
  });
});
