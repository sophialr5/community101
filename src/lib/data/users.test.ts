import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getUpcomingAttendanceForUser } from "@/lib/data/users";

describe("getUpcomingAttendanceForUser", () => {
  it("returns the member's future attendance, not the organizer's or outsider's", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@example.com" } });

    const memberAttendance = await getUpcomingAttendanceForUser(member.id);
    const organizerAttendance = await getUpcomingAttendanceForUser(organizer.id);

    expect(memberAttendance.length).toBeGreaterThan(0);
    expect(memberAttendance[0].occurrence.activity.title).toBe("Thursday Morning Run Club");
    expect(organizerAttendance.length).toBe(0);
  });

  it("excludes a past occurrence even though the member attended it", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    const pastOccurrence = await prisma.occurrence.findFirstOrThrow({
      where: { activity: { title: "Thursday Morning Run Club" }, startsAt: { lt: new Date() } },
    });

    const memberAttendance = await getUpcomingAttendanceForUser(member.id);

    expect(memberAttendance.every((a) => a.occurrenceId !== pastOccurrence.id)).toBe(true);
    expect(memberAttendance.every((a) => a.occurrence.startsAt.getTime() >= Date.now())).toBe(true);
  });
});
