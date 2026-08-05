import { headers } from "next/headers";
import Image from "next/image";
import { requirePageSessionAndCommunity } from "@/lib/page-session";
import { getCommunityMembers } from "@/lib/data/community";
import { InviteLinkCard } from "@/components/invite-link-card";

export default async function GroupPage() {
  const { community } = await requirePageSessionAndCommunity();
  const members = await getCommunityMembers(community.id);

  const headersList = await headers();
  const host = headersList.get("host");
  const protocol = host?.startsWith("localhost") ? "http" : "https";
  const inviteUrl = `${protocol}://${host}/invite/${community.inviteCode}`;

  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      <div>
        <h1 className="text-lg font-semibold">{community.name}</h1>
        <p className="text-sm text-zinc-500">
          {members.length} member{members.length === 1 ? "" : "s"}
        </p>
      </div>

      <InviteLinkCard url={inviteUrl} />

      <ul className="flex flex-col gap-3">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3">
            {m.user.image && <Image src={m.user.image} alt="" width={36} height={36} className="rounded-full" />}
            <span className="text-sm font-medium">{m.user.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
