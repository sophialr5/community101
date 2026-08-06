import { requireSession } from "@/lib/api/session";
import { patchProfileSchema } from "@/lib/api/schemas";
import { getProfile, patchProfile } from "@/lib/api/handlers/profile";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function GET() {
  try {
    const session = await requireSession();
    const profile = await getProfile(session.user.id);
    return dataResponse(profile);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const body = patchProfileSchema.parse(await request.json());
    const profile = await patchProfile(session.user.id, body);
    return dataResponse(profile);
  } catch (error) {
    return handleApiError(error);
  }
}
