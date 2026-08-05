import { describe, expect, it } from "vitest";
import { isPrivateOrReservedIp, assertHostIsSafe, fetchUrlSafely, UnsafeUrlError } from "@/lib/link-import/url-safety";

describe("isPrivateOrReservedIp", () => {
  it("flags loopback, private, and link-local IPv4 ranges", () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("172.16.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.1")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true); // cloud metadata endpoint
  });

  it("allows ordinary public IPv4 addresses", () => {
    expect(isPrivateOrReservedIp("8.8.8.8")).toBe(false);
    expect(isPrivateOrReservedIp("172.15.0.1")).toBe(false); // just outside the 172.16-31 private range
    expect(isPrivateOrReservedIp("172.32.0.1")).toBe(false); // just outside on the other side
  });

  it("flags IPv6 loopback and link-local", () => {
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("fe80::1")).toBe(true);
  });

  it("refuses malformed input rather than allowing it", () => {
    expect(isPrivateOrReservedIp("not-an-ip")).toBe(true);
  });
});

// Real DNS lookups against stable, well-known hostnames — fast and non-flaky, unlike
// an actual HTTP fetch of arbitrary content, which stays out of the automated suite.
describe("assertHostIsSafe", () => {
  it("rejects localhost without a DNS lookup", async () => {
    await expect(assertHostIsSafe("localhost")).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("allows a real public hostname", async () => {
    await expect(assertHostIsSafe("example.com")).resolves.toBeUndefined();
  });

  it("rejects a hostname that fails to resolve", async () => {
    await expect(assertHostIsSafe("this-domain-should-not-exist-community-app-test.invalid")).rejects.toBeInstanceOf(
      UnsafeUrlError
    );
  });
});

// Only the pre-fetch rejection paths are tested — these fail before any real HTTP
// request happens. The successful-fetch path isn't automated, consistent with keeping
// live fetches of arbitrary third-party content out of npm test.
describe("fetchUrlSafely", () => {
  it("rejects a non-http(s) protocol before attempting any fetch", async () => {
    await expect(fetchUrlSafely("file:///etc/passwd")).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("rejects an unsafe host before attempting any fetch", async () => {
    await expect(fetchUrlSafely("http://169.254.169.254/latest/meta-data/")).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(fetchUrlSafely("http://localhost:3000/api/cron")).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it("rejects a malformed URL", async () => {
    await expect(fetchUrlSafely("not a url")).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
