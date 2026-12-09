/**
 * Calls of the /agents_md/... endpoints of the local dev server (see ../express/ENDPOINTS.md) and types of
 * their responses, shared by all tabs of the UI.
 *
 *   const { list, tags } = await api<SearchResponse>("POST", "/snippet/search", { tags: ["css"] });
 *   const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent("css/nesting.md")}`);
 *
 * Not 2xx response -> throws Error with "error" of the response as the message.
 */

// criteria of the search, also elements of "priority"
export type Field = "description" | "body" | "tags" | "dir";

// one row of POST /agents_md/snippet/search
export type SearchItem = {
  snippet: string;
  score: number | null;
  scores: Record<Field, number | null>;
  description: string | null;
  created: string | null;
  tags: string[];
};

export type SearchResponse = {
  list: SearchItem[];
  // all tags of all snippets
  tags: string[];
};

// response of GET / POST / PUT /agents_md/snippet
export type Snippet = {
  meta: {
    description: string | null;
    created: string | null;
    tags: string[];
    relative_path: string;
  };
  body: string;
};

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/agents_md${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const json = await res.json();

  if (res.ok) {
    return json;
  }

  throw new Error(json.error || `HTTP ${res.status}`);
}
