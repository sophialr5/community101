import { requireSession } from "@/lib/api/session";
import { createPostSchema } from "@/lib/api/schemas";
import { createPost } from "@/lib/api/handlers/posts";
import { dataResponse, handleApiError } from "@/lib/api/response";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = createPostSchema.parse(await request.json());
    const post = await createPost(session.user.id, body);
    return dataResponse(post, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
