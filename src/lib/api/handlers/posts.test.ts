import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createPost } from "@/lib/api/handlers/posts";
import { ForbiddenError } from "@/lib/errors";

describe("createPost", () => {
  const createdIds: string[] = [];

  afterAll(async () => {
    if (createdIds.length > 0) {
      await prisma.post.deleteMany({ where: { id: { in: createdIds } } });
    }
  });

  it("lets a member create a post", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const post = await createPost(member.id, { communityId: community.id, body: "Anyone want to hike Sunday?" });
    createdIds.push(post.id);

    expect(post.userId).toBe(member.id);
    expect(post.body).toBe("Anyone want to hike Sunday?");
  });

  it("rejects a non-member", async () => {
    const community = await prisma.community.findUniqueOrThrow({ where: { inviteCode: "pilot-community" } });
    const outsider = await prisma.user.findUniqueOrThrow({ where: { email: "outsider@example.com" } });

    await expect(
      createPost(outsider.id, { communityId: community.id, body: "Should not be allowed" })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
