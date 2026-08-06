import { afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { getProfile, patchProfile } from "@/lib/api/handlers/profile";

// Uses the shared "member" fixture, same as other handler tests — safe because
// vitest.config.mts sets fileParallelism: false, so no other test file's use of this
// user runs concurrently. Every test resets interestedCategories/availability
// afterward so it doesn't leak into other describe blocks in this same file or others
// (e.g. src/lib/data/activities.test.ts also touches this user's profile fields).
describe("profile", () => {
  afterEach(async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });
    await prisma.user.update({ where: { id: member.id }, data: { interestedCategories: [] } });
    await prisma.availability.deleteMany({ where: { userId: member.id } });
  });

  it("getProfile returns empty interests and availability by default", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const profile = await getProfile(member.id);
    expect(profile.interestedCategories).toEqual([]);
    expect(profile.availability).toEqual([]);
  });

  it("patchProfile sets interestedCategories", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const profile = await patchProfile(member.id, { interestedCategories: ["FITNESS", "OUTDOORS"] });
    expect(profile.interestedCategories.sort()).toEqual(["FITNESS", "OUTDOORS"]);

    // A second patch replaces the set, doesn't merge into it.
    const replaced = await patchProfile(member.id, { interestedCategories: ["SOCIAL"] });
    expect(replaced.interestedCategories).toEqual(["SOCIAL"]);
  });

  it("patchProfile upserts only the availability days included in the input", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    const afterFirst = await patchProfile(member.id, {
      availability: [
        { dayOfWeek: 1, isOpen: false },
        { dayOfWeek: 4, isOpen: false },
      ],
    });
    expect(afterFirst.availability).toHaveLength(2);
    expect(afterFirst.availability.find((a) => a.dayOfWeek === 1)?.isOpen).toBe(false);

    // Patching a different day leaves the earlier two untouched.
    const afterSecond = await patchProfile(member.id, { availability: [{ dayOfWeek: 2, isOpen: false }] });
    expect(afterSecond.availability).toHaveLength(3);

    // Re-patching an existing day updates it in place rather than duplicating.
    const afterReopen = await patchProfile(member.id, { availability: [{ dayOfWeek: 1, isOpen: true }] });
    expect(afterReopen.availability).toHaveLength(3);
    expect(afterReopen.availability.find((a) => a.dayOfWeek === 1)?.isOpen).toBe(true);
  });

  it("interestedCategories and availability patch independently", async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { email: "member@example.com" } });

    await patchProfile(member.id, { interestedCategories: ["FITNESS"] });
    const profile = await patchProfile(member.id, { availability: [{ dayOfWeek: 0, isOpen: false }] });

    // Patching availability alone didn't wipe the interests set moments earlier.
    expect(profile.interestedCategories).toEqual(["FITNESS"]);
    expect(profile.availability).toHaveLength(1);
  });
});
