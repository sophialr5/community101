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

  // A few days out, well inside any reasonable Phase 4 { from, to } test window.
  // Computed relative to "now" each run, not a fixed date — re-running seed on a
  // different day creates a new Occurrence rather than reusing a stale one, which is
  // fine at pilot scale (old rows don't break anything, just accumulate).
  const occurrenceDate = new Date();
  occurrenceDate.setUTCDate(occurrenceDate.getUTCDate() + 3);
  occurrenceDate.setUTCHours(0, 0, 0, 0);
  const startsAt = new Date(occurrenceDate);
  startsAt.setUTCHours(11, 0, 0, 0); // 7am ET

  const occurrence = await prisma.occurrence.upsert({
    where: { activityId_date: { activityId: activity.id, date: occurrenceDate } },
    update: {},
    create: { activityId: activity.id, date: occurrenceDate, startsAt },
  });

  // member marks "I'm in" for the seeded Occurrence.
  const attendance = await prisma.attendance.upsert({
    where: { userId_occurrenceId: { userId: member.id, occurrenceId: occurrence.id } },
    update: {},
    create: { userId: member.id, occurrenceId: occurrence.id },
  });

  // A past Occurrence + member Attendance on it — the negative case for
  // getUpcomingAttendanceForUser's startsAt (not date) filtering decision.
  const pastOccurrenceDate = new Date();
  pastOccurrenceDate.setUTCDate(pastOccurrenceDate.getUTCDate() - 7);
  pastOccurrenceDate.setUTCHours(0, 0, 0, 0);
  const pastStartsAt = new Date(pastOccurrenceDate);
  pastStartsAt.setUTCHours(11, 0, 0, 0);

  const pastOccurrence = await prisma.occurrence.upsert({
    where: { activityId_date: { activityId: activity.id, date: pastOccurrenceDate } },
    update: {},
    create: { activityId: activity.id, date: pastOccurrenceDate, startsAt: pastStartsAt },
  });

  await prisma.attendance.upsert({
    where: { userId_occurrenceId: { userId: member.id, occurrenceId: pastOccurrence.id } },
    update: {},
    create: { userId: member.id, occurrenceId: pastOccurrence.id },
  });

  // Manual posts, not tied to an occurrence — exercises the Post side of the feed,
  // and gives getFeedForCommunity's cursor pagination more than one item to page over.
  const postBodies = ["Anyone want to do a Sunday hike?", "Great turnout at the run club this week!"];
  const posts = [];
  for (const body of postBodies) {
    const post =
      (await prisma.post.findFirst({ where: { communityId: community.id, body } })) ??
      (await prisma.post.create({ data: { userId: organizer.id, communityId: community.id, body } }));
    posts.push(post);
  }

  console.log("Seeded:", {
    community: community.name,
    users: [organizer.email, member.email, outsider.email],
    activity: activity.title,
    occurrence: occurrence.date,
    pastOccurrence: pastOccurrence.date,
    attendance: attendance.id,
    posts: posts.map((p) => p.body),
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
