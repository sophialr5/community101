import * as cheerio from "cheerio";

export type ParsedEventMetadata = {
  title: string;
  location: string | null;
  startDate: Date | null;
  imageUrl: string | null;
};

// schema.org Event JSON-LD first (most platforms that care about SEO publish this —
// explicit startDate/location/name), OpenGraph tags as a fallback (near-universal, but
// rarely includes a structured date). architecture.md "External event import".
export function parseEventMetadata(html: string): ParsedEventMetadata {
  const $ = cheerio.load(html);

  const jsonLdEvent = findJsonLdEvent($);
  if (jsonLdEvent) {
    return {
      title: jsonLdEvent.name ?? ogTitle($) ?? "Untitled event",
      // og:description is a marketing blurb, not a location — conflating them was a
      // real bug (a summit's ad copy ended up in the location field), caught live.
      // JSON-LD's own location field or nothing; no OpenGraph fallback for location.
      location: extractLocation(jsonLdEvent.location),
      startDate: jsonLdEvent.startDate ? parseDateSafely(jsonLdEvent.startDate) : null,
      imageUrl: extractImage(jsonLdEvent.image) ?? ogImage($),
    };
  }

  return {
    title: ogTitle($) ?? $("title").first().text().trim() ?? "Untitled event",
    location: null, // OpenGraph has no location field; og:description is not a location
    startDate: null, // OpenGraph has no standard structured date field
    imageUrl: ogImage($),
  };
}

type JsonLdEvent = {
  name?: string;
  startDate?: string;
  location?: unknown;
  image?: unknown;
};

function findJsonLdEvent($: cheerio.CheerioAPI): JsonLdEvent | null {
  const scripts = $('script[type="application/ld+json"]');
  for (const el of scripts.toArray()) {
    const raw = $(el).text();
    if (!raw?.trim()) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue; // malformed JSON-LD on the page — skip it, don't fail the whole parse
    }

    const candidates = Array.isArray(parsed) ? parsed : [parsed];
    for (const candidate of candidates) {
      const event = findEventInGraph(candidate);
      if (event) return event as JsonLdEvent;
    }
  }
  return null;
}

// JSON-LD sometimes nests the actual entries under "@graph" instead of being top-level.
function findEventInGraph(node: unknown): JsonLdEvent | null {
  if (!node || typeof node !== "object") return null;
  const obj = node as Record<string, unknown>;

  if (isEventType(obj["@type"])) return obj as JsonLdEvent;

  if (Array.isArray(obj["@graph"])) {
    for (const child of obj["@graph"]) {
      const event = findEventInGraph(child);
      if (event) return event;
    }
  }
  return null;
}

function isEventType(type: unknown): boolean {
  if (typeof type === "string") return type === "Event" || type.endsWith("Event");
  if (Array.isArray(type)) return type.some(isEventType);
  return false;
}

function extractLocation(location: unknown): string | null {
  if (!location) return null;
  if (typeof location === "string") return location;
  if (typeof location === "object") {
    const obj = location as Record<string, unknown>;
    if (typeof obj.name === "string") return obj.name;
    if (typeof obj.address === "string") return obj.address;
    if (obj.address && typeof obj.address === "object") {
      const addr = obj.address as Record<string, unknown>;
      if (typeof addr.streetAddress === "string") return addr.streetAddress;
    }
  }
  return null;
}

function extractImage(image: unknown): string | null {
  if (typeof image === "string") return image;
  if (Array.isArray(image) && typeof image[0] === "string") return image[0];
  if (image && typeof image === "object") {
    const obj = image as Record<string, unknown>;
    if (typeof obj.url === "string") return obj.url;
  }
  return null;
}

function parseDateSafely(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function ogTitle($: cheerio.CheerioAPI): string | null {
  return $('meta[property="og:title"]').attr("content")?.trim() || null;
}

function ogImage($: cheerio.CheerioAPI): string | null {
  return $('meta[property="og:image"]').attr("content")?.trim() || null;
}
