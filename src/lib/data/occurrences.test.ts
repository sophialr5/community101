import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getOccurrenceWithAttendance } from "@/lib/data/occurrences";

describe("getOccurrenceWithAttendance", () => {
  it("returns the occurrence with its activity and full attendee list", async () => {
    const occurrence = await prisma.occurrence.findFirstOrThrow({
      where: { activity: { title: "Thursday Morning Run Club" } },
    });

    const result = await getOccurrenceWithAttendance(occurrence.id);

    expect(result?.id).toBe(occurrence.id);
    expect(result?.activity.title).toBe("Thursday Morning Run Club");
    expect(result?.attendances.length).toBeGreaterThan(0);
    expect(result?.attendances[0].user).toHaveProperty("name");
    expect(result?.attendances[0].user).not.toHaveProperty("email");
  });

  it("returns null for a nonexistent occurrence", async () => {
    const result = await getOccurrenceWithAttendance("nonexistent-id");
    expect(result).toBeNull();
  });
});
