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

  it("pages via cursor with no duplicates and the same order as one unpaginated fetch", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });

    const full = await getFeedForCommunity(community.id, { limit: 100 });
    expect(full.items.length).toBeGreaterThanOrEqual(2); // seed guarantees at least 2 posts + 1 attendance

    const pageSize = Math.max(1, Math.floor(full.items.length / 2));
    const page1 = await getFeedForCommunity(community.id, { limit: pageSize });
    expect(page1.items.length).toBe(pageSize);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await getFeedForCommunity(community.id, { cursor: page1.nextCursor!, limit: 100 });

    const page1Ids = new Set(page1.items.map((i) => i.id));
    expect(page2.items.every((i) => !page1Ids.has(i.id))).toBe(true);

    const combinedIds = [...page1.items, ...page2.items].map((i) => i.id);
    const fullIds = full.items.map((i) => i.id);
    expect(combinedIds).toEqual(fullIds.slice(0, combinedIds.length));
  });
});
