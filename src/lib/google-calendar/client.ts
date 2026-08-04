import { google } from "googleapis";
import { classifyCalendarError, RevokedAccessError } from "@/lib/google-calendar/errors";

function createAuthorizedClient(refreshToken: string) {
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: refreshToken });
  return auth;
}

// Given a stored refresh_token, get a fresh access_token (architecture.md Mutation
// layer: "Given a user's stored refresh token, gets a fresh access token"). Reuses a
// cached, still-valid token or refreshes automatically — this is what makes "401
// expired access token" mostly a non-event rather than something callers handle.
export async function getFreshAccessToken(refreshToken: string): Promise<string> {
  const auth = createAuthorizedClient(refreshToken);
  try {
    const { token } = await auth.getAccessToken();
    if (!token) throw new Error("Google did not return an access token");
    return token;
  } catch (error) {
    if (classifyCalendarError(error) === "REVOKED") {
      throw new RevokedAccessError();
    }
    throw error;
  }
}

// Scoped to calendar.events only (never full calendar access) — matches the OAuth
// scope actually requested in src/auth.ts.
export function calendarClientFor(refreshToken: string) {
  const auth = createAuthorizedClient(refreshToken);
  return google.calendar({ version: "v3", auth });
}
