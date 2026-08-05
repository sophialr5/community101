import { describe, expect, it } from "vitest";
import { parseEventMetadata } from "@/lib/link-import/parse-event-metadata";

function htmlWithJsonLd(jsonLd: unknown, extraHead = ""): string {
  return `<!doctype html><html><head>${extraHead}<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head><body></body></html>`;
}

describe("parseEventMetadata", () => {
  it("extracts title, location, startDate, and image from schema.org Event JSON-LD", () => {
    const html = htmlWithJsonLd({
      "@context": "https://schema.org",
      "@type": "Event",
      name: "Thursday Morning Run Club",
      startDate: "2026-08-06T11:00:00Z",
      location: { "@type": "Place", name: "Central Park, Engineers' Gate" },
      image: "https://example.com/event.jpg",
    });

    const result = parseEventMetadata(html);
    expect(result.title).toBe("Thursday Morning Run Club");
    expect(result.location).toBe("Central Park, Engineers' Gate");
    expect(result.startDate?.toISOString()).toBe("2026-08-06T11:00:00.000Z");
    expect(result.imageUrl).toBe("https://example.com/event.jpg");
  });

  it("finds an Event nested under @graph", () => {
    const html = htmlWithJsonLd({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: "Some page" },
        { "@type": "Event", name: "Nested Event", startDate: "2026-09-01T00:00:00Z" },
      ],
    });

    const result = parseEventMetadata(html);
    expect(result.title).toBe("Nested Event");
    expect(result.startDate?.toISOString()).toBe("2026-09-01T00:00:00.000Z");
  });

  it("falls back to OpenGraph tags when there's no JSON-LD Event, but never uses og:description as a location", () => {
    // Real bug caught live: og:description is a marketing blurb, not a location —
    // using it as a location fallback put ad copy in the location field.
    const html = `<!doctype html><html><head>
      <meta property="og:title" content="OG Fallback Event">
      <meta property="og:description" content="Not a location, just marketing copy">
      <meta property="og:image" content="https://example.com/og.jpg">
      </head><body></body></html>`;

    const result = parseEventMetadata(html);
    expect(result.title).toBe("OG Fallback Event");
    expect(result.location).toBeNull();
    expect(result.imageUrl).toBe("https://example.com/og.jpg");
    expect(result.startDate).toBeNull(); // OpenGraph has no standard structured date
  });

  it("uses JSON-LD's own location, never og:description, even when JSON-LD has no location", () => {
    const html = htmlWithJsonLd(
      { "@type": "Event", name: "No Location Event", startDate: "2026-08-06T11:00:00Z" },
      `<meta property="og:description" content="Should not leak into location">`
    );

    const result = parseEventMetadata(html);
    expect(result.location).toBeNull();
  });

  it("falls back to the <title> tag when neither JSON-LD nor OpenGraph is present", () => {
    const html = `<!doctype html><html><head><title>Plain Title</title></head><body></body></html>`;

    const result = parseEventMetadata(html);
    expect(result.title).toBe("Plain Title");
    expect(result.location).toBeNull();
    expect(result.startDate).toBeNull();
    expect(result.imageUrl).toBeNull();
  });

  it("doesn't throw on malformed JSON-LD, falls back gracefully instead", () => {
    const html = `<!doctype html><html><head>
      <script type="application/ld+json">{ not valid json </script>
      <meta property="og:title" content="Still Works">
      </head><body></body></html>`;

    const result = parseEventMetadata(html);
    expect(result.title).toBe("Still Works");
  });

  it("ignores a JSON-LD block that isn't an Event", () => {
    const html = htmlWithJsonLd(
      { "@type": "Organization", name: "Not An Event" },
      `<meta property="og:title" content="OG Title Wins Instead">`
    );

    const result = parseEventMetadata(html);
    expect(result.title).toBe("OG Title Wins Instead");
  });
});
