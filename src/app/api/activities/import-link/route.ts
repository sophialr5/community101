import { requireSession } from "@/lib/api/session";
import { importLinkSchema } from "@/lib/api/schemas";
import { importActivityFromLink } from "@/lib/api/handlers/import-link";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = importLinkSchema.parse(await request.json());
    const activity = await importActivityFromLink(session.user.id, body);
    return dataResponse(activity, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
