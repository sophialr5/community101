import { requireSession } from "@/lib/api/session";
import { patchOccurrenceSchema } from "@/lib/api/schemas";
import { getOccurrence, patchOccurrence } from "@/lib/api/handlers/occurrences";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const { id } = await params;
    const occurrence = await getOccurrence(session.user.id, id);
    return dataResponse(occurrence);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const body = patchOccurrenceSchema.parse(await request.json());
    const { id } = await params;
    const occurrence = await patchOccurrence(session.user.id, id, body);
    return dataResponse(occurrence);
  } catch (error) {
    return handleApiError(error);
  }
}
