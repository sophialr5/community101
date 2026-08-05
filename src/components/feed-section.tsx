"use client";

import { useState, useTransition } from "react";
import useSWR from "swr";
import { apiClient, ApiError } from "@/lib/api-client";
import type { listFeed } from "@/lib/api/handlers/feed";

type Feed = Awaited<ReturnType<typeof listFeed>>;

// Explicit locale — see the same note in activities-list.tsx.
function formatTimestamp(value: Date | string): string {
  return new Date(value).toLocaleString("en-US");
}

// Combines the composer and the list (rather than two separate components) so posting
// can trigger an immediate refresh instead of waiting up to the ~20s poll interval.
export function FeedSection({ communityId, initialData }: { communityId: string; initialData: Feed }) {
  const { data, mutate } = useSWR(["feed", communityId], () => apiClient.listFeed({ communityId }), {
    fallbackData: initialData,
    refreshInterval: 20000,
  });

  const feed = data ?? initialData;

  return (
    <div className="flex flex-col">
      <PostComposer communityId={communityId} onPosted={() => mutate()} />
      {feed.items.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-500">
          Nothing yet — be the first to post or mark yourself in.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-black/10 dark:divide-white/10">
          {feed.items.map((item) => (
            <li key={`${item.type}-${item.id}`} className="px-4 py-3">
              {item.type === "post" ? (
                <div>
                  <p className="text-sm">
                    <span className="font-medium">{item.post.user.name}</span> {item.post.body}
                  </p>
                  <p className="text-xs text-zinc-500">{formatTimestamp(item.createdAt)}</p>
                </div>
              ) : (
                <div>
                  <p className="text-sm">
                    <span className="font-medium">{item.attendance.user.name}</span> is in for{" "}
                    <span className="font-medium">{item.attendance.occurrence.activity.title}</span>
                  </p>
                  <p className="text-xs text-zinc-500">{formatTimestamp(item.createdAt)}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PostComposer({ communityId, onPosted }: { communityId: string; onPosted?: () => void }) {
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setError(null);
    startTransition(async () => {
      try {
        await apiClient.createPost({ communityId, body: body.trim() });
        setBody("");
        onPosted?.();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Something went wrong — try again");
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-b border-black/10 px-4 py-3 dark:border-white/10">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Anyone want to..."
        rows={2}
        className="resize-none rounded-lg border border-black/15 px-3 py-2 text-sm dark:border-white/20 dark:bg-transparent"
      />
      <button
        type="submit"
        disabled={pending || !body.trim()}
        className="self-end rounded-full bg-foreground px-4 py-1.5 text-sm font-medium text-background disabled:opacity-50"
      >
        Post
      </button>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </form>
  );
}
