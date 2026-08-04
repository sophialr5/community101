// The client never calls fetch directly against /api/* — this is the one place in the
// codebase that knows the API's shape (architecture.md API contract).
import type {
  ActivitiesQueryInput,
  CreateAttendanceInput,
  FeedQueryInput,
  PatchActivityInput,
  PatchOccurrenceInput,
} from "@/lib/api/schemas";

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
    request("/api/attendance", { method: "POST", body: JSON.stringify(input) }),

  deleteAttendance: (id: string) => request(`/api/attendance/${id}`, { method: "DELETE" }),

  listActivities: (query: ActivitiesQueryInput) => request(`/api/activities?${toQueryString(query)}`),

  patchActivity: (id: string, patch: PatchActivityInput) =>
    request(`/api/activities/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  getOccurrence: (id: string) => request(`/api/occurrences/${id}`),

  patchOccurrence: (id: string, patch: PatchOccurrenceInput) =>
    request(`/api/occurrences/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),

  listFeed: (query: FeedQueryInput) => request(`/api/feed?${toQueryString(query)}`),
};
