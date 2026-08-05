// Fetching an arbitrary user-submitted URL server-side is a real SSRF surface —
// someone could submit a cloud metadata endpoint or an internal address to probe
// infrastructure from the server. Pure, no-network check first (testable with literal
// IP strings), then a real-DNS-lookup wrapper that guards against DNS-rebinding-style
// bypasses (a hostname that *resolves* to a private IP, not just a private IP typed
// directly into the URL).
import { promises as dns } from "node:dns";

export function isPrivateOrReservedIp(ip: string): boolean {
  // IPv6
  if (ip.includes(":")) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1") return true; // loopback
    if (normalized.startsWith("fe80:")) return true; // link-local
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // unique local
    if (normalized.startsWith("::ffff:")) {
      // IPv4-mapped IPv6 — check the embedded IPv4 address
      return isPrivateOrReservedIp(normalized.replace("::ffff:", ""));
    }
    return false;
  }

  // IPv4
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true; // malformed -> refuse, not allow

  const [a, b] = parts;
  if (a === 127) return true; // loopback
  if (a === 10) return true; // private
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 169 && b === 254) return true; // link-local (includes cloud metadata endpoints)
  if (a === 0) return true; // "this network"
  return false;
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

// Real DNS lookup — deliberately not mocked. Fast/stable enough against well-known
// public hostnames to run in the automated suite (consistent with this project's
// "hit the real thing" testing philosophy elsewhere), unlike an actual HTTP fetch of
// arbitrary third-party content, which stays out of the automated suite.
export async function assertHostIsSafe(hostname: string): Promise<void> {
  if (hostname === "localhost") throw new UnsafeUrlError("localhost is not allowed");

  let addresses: string[];
  try {
    const results = await dns.lookup(hostname, { all: true });
    addresses = results.map((r) => r.address);
  } catch {
    throw new UnsafeUrlError(`Could not resolve hostname: ${hostname}`);
  }

  if (addresses.length === 0) throw new UnsafeUrlError(`Could not resolve hostname: ${hostname}`);

  for (const address of addresses) {
    if (isPrivateOrReservedIp(address)) {
      throw new UnsafeUrlError(`${hostname} resolves to a private/reserved address`);
    }
  }
}

const MAX_RESPONSE_BYTES = 2_000_000; // 2MB — a normal HTML page is nowhere near this
const FETCH_TIMEOUT_MS = 8000;

export async function fetchUrlSafely(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeUrlError("Not a valid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeUrlError(`Unsupported protocol: ${parsed.protocol}`);
  }

  await assertHostIsSafe(parsed.hostname);

  // redirect: "manual" deliberately, not "follow" — a public URL could redirect to an
  // internal address, which would skip the DNS safety check above entirely (a classic
  // SSRF bypass). Refusing redirects is simpler and safer than re-validating each hop;
  // the user can paste the final URL directly if needed.
  const response = await fetch(parsed.toString(), {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "manual",
  });

  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    throw new UnsafeUrlError("That link redirects elsewhere — paste the final destination URL instead");
  }

  if (!response.ok) {
    throw new Error(`Fetch failed: ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) {
    throw new Error(`Unexpected content type: ${contentType}`);
  }

  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_RESPONSE_BYTES) {
    throw new Error("Response too large");
  }

  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) {
    throw new Error("Response too large");
  }

  return text;
}
