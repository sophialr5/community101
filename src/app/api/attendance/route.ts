import { requireSession } from "@/lib/api/session";
import { createAttendanceSchema } from "@/lib/api/schemas";
import { createAttendance } from "@/lib/api/handlers/attendance";
import { dataResponse, handleApiError } from "@/lib/api/response";

// auth check -> zod validation -> authorization check (inside createAttendance) ->
// business logic, in that order (architecture.md API contract).
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = createAttendanceSchema.parse(await request.json());
    const attendance = await createAttendance(session.user.id, body);
    return dataResponse(attendance, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
