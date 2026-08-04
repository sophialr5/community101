import { prisma } from "@/lib/prisma";

async function main() {
  const community = await prisma.community.upsert({
    where: { inviteCode: "pilot-community" },
    update: {},
    create: {
      name: "Pilot Community",
      inviteCode: "pilot-community",
    },
  });

  const organizer = await prisma.user.upsert({
    where: { email: "organizer@example.com" },
    update: {},
    create: {
      name: "Organizer Test User",
      email: "organizer@example.com",
    },
  });

  const member = await prisma.user.upsert({
    where: { email: "member@example.com" },
    update: {},
    create: {
      name: "Member Test User",
      email: "member@example.com",
    },
  });

  // Deliberately never given a Membership — the non-member case for
  // requireCommunityMembership's authorization test (Phase 3).
  const outsider = await prisma.user.upsert({
    where: { email: "outsider@example.com" },
    update: {},
    create: {
      name: "Outsider Test User",
      email: "outsider@example.com",
    },
  });

  for (const user of [organizer, member]) {
    await prisma.membership.upsert({
      where: { userId_communityId: { userId: user.id, communityId: community.id } },
      update: {},
      create: { userId: user.id, communityId: community.id },
    });
  }

  const activity =
    (await prisma.activity.findFirst({
      where: { communityId: community.id, title: "Thursday Morning Run Club" },
    })) ??
    (await prisma.activity.create({
      data: {
        communityId: community.id,
        organizerId: organizer.id,
        title: "Thursday Morning Run Club",
        category: "running",
        location: "Central Park, Engineers' Gate",
        recurrence: "WEEKLY",
        dayOfWeek: 4, // Thursday
      },
    }));

  console.log("Seeded:", {
    community: community.name,
    users: [organizer.email, member.email, outsider.email],
    activity: activity.title,
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
