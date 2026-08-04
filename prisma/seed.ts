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

  for (const user of [organizer, member]) {
    await prisma.membership.upsert({
      where: { userId_communityId: { userId: user.id, communityId: community.id } },
      update: {},
      create: { userId: user.id, communityId: community.id },
    });
  }

  console.log("Seeded:", { community: community.name, users: [organizer.email, member.email] });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
