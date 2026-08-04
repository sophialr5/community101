import { describe, expect, it } from "vitest";
import { z } from "zod";
import { dataResponse, handleApiError } from "@/lib/api/response";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";

describe("dataResponse", () => {
  it("wraps the payload in { data } with the given status", async () => {
    const response = dataResponse({ id: "abc" }, 201);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: { id: "abc" } });
  });

  it("defaults to 200", async () => {
    const response = dataResponse({ ok: true });
    expect(response.status).toBe(200);
  });
});

describe("handleApiError", () => {
  it("maps a typed AppError to { error: { code, message } } with its own status", async () => {
    const response = handleApiError(new ForbiddenError("nope"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { code: "FORBIDDEN", message: "nope" } });
  });

  it("maps UnauthorizedError to 401 and NotFoundError to 404", async () => {
    expect(handleApiError(new UnauthorizedError()).status).toBe(401);
    expect(handleApiError(new NotFoundError()).status).toBe(404);
  });

  it("maps a ZodError to 422 VALIDATION_ERROR", async () => {
    const schema = z.object({ id: z.string() });
    const result = schema.safeParse({ id: 5 });
    expect(result.success).toBe(false);
    if (result.success) return;

    const response = handleApiError(result.error);
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("maps an unrecognized error to a generic 500, without leaking its message", async () => {
    const response = handleApiError(new Error("some internal detail nobody should see"));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.error.code).toBe("INTERNAL_ERROR");
    expect(body.error.message).not.toContain("internal detail");
  });
});
