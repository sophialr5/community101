import { prisma } from "@/lib/prisma";
import { PUBLIC_USER_SELECT } from "@/lib/data/public-user-select";

// Feed Server Component; GET /api/feed polling. Cursor-paginated, not "everything,
// reverse-chron" (architecture.md Data access) — merges two tables (Post, Attendance)
// into one reverse-chron feed. Prisma has no UNION, so each side is queried bounded by
// the cursor/limit, merged and re-sliced in application code. Cursor ties break on
// createdAt alone (no id tiebreak) — fine at pilot scale, not exact under same-millisecond
// collisions, which don't happen at this volume.

type FeedCursor = { createdAt: string; id: string };

function encodeCursor(item: { createdAt: Date; id: string }): string {
  const payload: FeedCursor = { createdAt: item.createdAt.toISOString(), id: item.id };
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function decodeCursor(cursor: string): FeedCursor {
  return JSON.parse(Buffer.from(cursor, "base64url").toString("utf-8"));
}

export async function getFeedForCommunity(
  communityId: string,
  { cursor, limit = 20 }: { cursor?: string; limit?: number }
) {
  const decoded = cursor ? decodeCursor(cursor) : null;
  const createdBefore = decoded ? { createdAt: { lt: new Date(decoded.createdAt) } } : {};

  const [posts, attendances] = await Promise.all([
    prisma.post.findMany({
      where: { communityId, ...createdBefore },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        user: { select: PUBLIC_USER_SELECT },
        occurrence: { include: { activity: true } },
        _count: { select: { replies: true, likes: true } },
      },
    }),
    prisma.attendance.findMany({
      where: { occurrence: { activity: { communityId } }, ...createdBefore },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        user: { select: PUBLIC_USER_SELECT },
        occurrence: { include: { activity: true } },
      },
    }),
  ]);

  const items = [
    ...posts.map((post) => ({ type: "post" as const, createdAt: post.createdAt, id: post.id, post })),
    ...attendances.map((attendance) => ({
      type: "attendance" as const,
      createdAt: attendance.createdAt,
      id: attendance.id,
      attendance,
    })),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);

  const nextCursor = items.length === limit ? encodeCursor(items[items.length - 1]) : null;

  return { items, nextCursor };
}
