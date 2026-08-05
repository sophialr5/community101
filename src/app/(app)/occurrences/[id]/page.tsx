import { notFound } from "next/navigation";
import { requirePageSessionAndCommunity } from "@/lib/page-session";
import { getOccurrenceWithAttendance } from "@/lib/data/occurrences";
import { OccurrenceDetail } from "@/components/occurrence-detail";

export default async function OccurrencePage(props: PageProps<"/occurrences/[id]">) {
  const { userId } = await requirePageSessionAndCommunity();
  const { id } = await props.params;

  const occurrence = await getOccurrenceWithAttendance(id);
  if (!occurrence) notFound();

  return <OccurrenceDetail occurrenceId={id} initialData={occurrence} viewerUserId={userId} />;
}
