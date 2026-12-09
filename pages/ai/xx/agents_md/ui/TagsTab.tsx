/**
 * Tab "Tags": list of all tags used in the library of snippets.
 *
 * The list lives in the parent and is replaced with "tags" of every /matcher and /snippet/search response,
 * so normally it is already up to date. "Refresh" calls GET /agents_md/snippet/tags (see ../express/ENDPOINTS.md).
 *
 * Click on a tag: opens tab "Snippets" with the search by that tag - both are state in the url (urlState.ts),
 * so it is just setting two params.
 */
import React, { useState } from "react";

import { api } from "./api.ts";

import { useSearchParams, useTabParams } from "./urlState.ts";

type Props = {
  allTags: string[];
  onTags: (tags: string[]) => void;
};

export default function TagsTab({ allTags, onTags }: Props) {
  const { setParam: setTabParam } = useTabParams();

  const { setParam: setSearchParam } = useSearchParams();

  // search by this one tag, in the tab "Snippets"
  function pick(tag: string) {
    setSearchParam("tags", [tag]);

    setTabParam("tab", "snippets");
  }

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);

    try {
      const json = await api<{ tags: string[] }>("GET", "/snippet/tags");

      onTags(json.tags);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="agents_md_tags">
      <p>
        All tags of all snippets: {allTags.length}. Click a tag to search snippets by it.{" "}
        <button
          type="button"
          className="secondary"
          onClick={refresh}
          disabled={loading}
          data-testid="agents-md-tags-refresh"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </p>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-tags-error">
          {error}
        </pre>
      )}

      <div className="agents_md_chips no-gcp-css" data-testid="agents-md-tags-list">
        {allTags.map((tag) => (
          <button key={tag} type="button" onClick={() => pick(tag)} data-testid={`agents-md-tags-tag-${tag}`}>
            {tag}
          </button>
        ))}
      </div>
    </div>
  );
}
