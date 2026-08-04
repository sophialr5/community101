import { requireSession } from "@/lib/api/session";
import { patchActivitySchema } from "@/lib/api/schemas";
import { patchActivity } from "@/lib/api/handlers/activities";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const body = patchActivitySchema.parse(await request.json());
    const { id } = await params;
    const activity = await patchActivity(session.user.id, id, body);
    return dataResponse(activity);
  } catch (error) {
    return handleApiError(error);
  }
}
