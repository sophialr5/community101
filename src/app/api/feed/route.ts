import { requireSession } from "@/lib/api/session";
import { feedQuerySchema } from "@/lib/api/schemas";
import { listFeed } from "@/lib/api/handlers/feed";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const query = feedQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const feed = await listFeed(session.user.id, query);
    return dataResponse(feed);
  } catch (error) {
    return handleApiError(error);
  }
}
