import { requireSession } from "@/lib/api/session";
import { activitiesQuerySchema } from "@/lib/api/schemas";
import { listActivities } from "@/lib/api/handlers/activities";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const query = activitiesQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const activities = await listActivities(session.user.id, query);
    return dataResponse(activities);
  } catch (error) {
    return handleApiError(error);
  }
}
