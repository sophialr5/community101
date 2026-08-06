// The client never calls fetch directly against /api/* — this is the one place in the
// codebase that knows the API's shape (architecture.md API contract).
import type {
  ActivitiesQueryInput,
  CreateAttendanceInput,
  CreatePostInput,
  FeedQueryInput,
  ImportLinkInput,
  PatchActivityInput,
  PatchOccurrenceInput,
  PatchProfileInput,
} from "@/lib/api/schemas";
import type { listActivities, patchActivity } from "@/lib/api/handlers/activities";
import type { getOccurrence, patchOccurrence } from "@/lib/api/handlers/occurrences";
import type { listFeed } from "@/lib/api/handlers/feed";
import type { createAttendance } from "@/lib/api/handlers/attendance";
import type { createPost } from "@/lib/api/handlers/posts";
import type { importActivityFromLink } from "@/lib/api/handlers/import-link";
import type { getProfile, patchProfile } from "@/lib/api/handlers/profile";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Envelope<T> = { data: T } | { error: { code: string; message: string } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    // Never reached the server at all — a distinct case from a rejected request
    // (architecture.md Error handling: "Internal /api/* failures").
    throw new ApiError("Couldn't reach the server, check your connection", "NETWORK_ERROR", 0);
  }

  const body = (await response.json()) as Envelope<T>;
  if ("error" in body) {
    throw new ApiError(body.error.message, body.error.code, response.status);
  }
  return body.data;
}

function toQueryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  return search.toString();
}

export const apiClient = {
  createAttendance: (input: CreateAttendanceInput) =>
    request<Awaited<ReturnType<typeof createAttendance>>>("/api/attendance", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteAttendance: (id: string) => request<{ id: string }>(`/api/attendance/${id}`, { method: "DELETE" }),

  listActivities: (query: ActivitiesQueryInput) =>
    request<Awaited<ReturnType<typeof listActivities>>>(`/api/activities?${toQueryString(query)}`),

  patchActivity: (id: string, patch: PatchActivityInput) =>
    request<Awaited<ReturnType<typeof patchActivity>>>(`/api/activities/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteActivity: (id: string) => request<{ id: string }>(`/api/activities/${id}`, { method: "DELETE" }),

  getOccurrence: (id: string) => request<Awaited<ReturnType<typeof getOccurrence>>>(`/api/occurrences/${id}`),

  patchOccurrence: (id: string, patch: PatchOccurrenceInput) =>
    request<Awaited<ReturnType<typeof patchOccurrence>>>(`/api/occurrences/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  listFeed: (query: FeedQueryInput) => request<Awaited<ReturnType<typeof listFeed>>>(`/api/feed?${toQueryString(query)}`),

  createPost: (input: CreatePostInput) =>
    request<Awaited<ReturnType<typeof createPost>>>("/api/posts", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  importActivityFromLink: (input: ImportLinkInput) =>
    request<Awaited<ReturnType<typeof importActivityFromLink>>>("/api/activities/import-link", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getProfile: () => request<Awaited<ReturnType<typeof getProfile>>>("/api/profile"),

  patchProfile: (input: PatchProfileInput) =>
    request<Awaited<ReturnType<typeof patchProfile>>>("/api/profile", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};
