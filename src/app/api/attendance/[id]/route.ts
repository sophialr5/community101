import { requireSession } from "@/lib/api/session";
import { removeAttendance } from "@/lib/api/handlers/attendance";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const { id } = await params;
    await removeAttendance(session.user.id, id);
    return dataResponse({ id });
  } catch (error) {
    return handleApiError(error);
  }
}
