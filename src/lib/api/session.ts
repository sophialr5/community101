import { auth } from "@/auth";
import { UnauthorizedError } from "@/lib/errors";

// Step 1 of every Route Handler, always first (architecture.md API contract order:
// auth check -> zod validation -> authorization check -> business logic).
export async function requireSession() {
  const session = await auth();
  if (!session?.user?.id) throw new UnauthorizedError();
  return session;
}
