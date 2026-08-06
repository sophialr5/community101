"use client";

import { useState } from "react";

// url is computed server-side (see group/page.tsx) and passed in whole — computing it
// here via window.location.origin caused a real hydration mismatch (server has no
// `window`, so it rendered just the path; the client then rendered the full origin and
// React flagged the mismatch), caught during Phase 7's browser verification pass.
export function InviteLinkCard({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API can fail (permissions, insecure context) — not worth an error
      // state for a convenience copy button; the link is still visible to copy by hand.
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Invite link</p>
      <p className="mt-1 break-all text-sm">{url}</p>
      <button
        type="button"
        onClick={copy}
        className="mt-3 rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground"
      >
        {copied ? "Copied!" : "Copy link"}
      </button>
    </div>
  );
}
