/**
 * Parse a GitHub repository reference into owner and repo.
 *
 * Accepts: owner/repo, github.com/owner/repo,
 * https://github.com/owner/repo, https://github.com/owner/repo.git,
 * with optional trailing slash, query string, or fragment.
 * Returns null for anything that is not a two-segment GitHub repo path.
 */

export interface RepoRef {
  owner: string;
  repo: string;
}

const SEGMENT = "[A-Za-z0-9_.-]+";

export function parseRepoUrl(input: string): RepoRef | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Plain owner/repo, no slashes beyond the one separator.
  const plain = new RegExp(`^(${SEGMENT})/(${SEGMENT})$`).exec(trimmed);
  if (plain) return { owner: plain[1], repo: plain[2].replace(/\.git$/, "") };

  // Full or partial URL. Strip scheme and host first.
  const withoutScheme = trimmed.replace(/^https?:\/\//i, "");
  const withoutHost = withoutScheme.replace(/^www\.github\.com\//i, "").replace(/^github\.com\//i, "");
  if (withoutHost === withoutScheme && !trimmed.startsWith("github.com")) {
    // Not a URL form and not a plain owner/repo.
    return null;
  }

  const path = withoutHost.split(/[?#]/)[0].replace(/\/+$/, "");
  const match = new RegExp(`^(${SEGMENT})/(${SEGMENT})$`).exec(path);
  if (!match) return null;
  return { owner: match[1], repo: match[2].replace(/\.git$/, "") };
}

export function repoSlug(ref: RepoRef): string {
  return `${ref.owner}/${ref.repo}`;
}
