// Thin read-only wrapper around the GitHub REST API (built-in fetch only).
// A token is optional for public data; set GITHUB_TOKEN (or --token) for
// private repos and a higher rate limit.
//
// Opt-in local cache: set MAINTAINER_KIT_CACHE_DIR to a directory and GET
// responses are cached there as JSON files (one per base-URL/token/path
// hash, TTL 1 hour by default, MAINTAINER_KIT_CACHE_TTL_MS overrides).
// Errors are never cached. Cache is off by default, so tests and normal
// runs are unaffected.
//
// Request timeout: every request aborts after MAINTAINER_KIT_TIMEOUT_MS
// (default 30_000 ms) with a clear error naming the path; pass
// { timeoutMs } to the constructor to override it per instance.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const BASE = 'https://api.github.com';
const PAGE_SIZE = 100;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_TIMEOUT_MS = 30_000;
/** Default cap on concurrent tasks for mapWithConcurrency. */
export const DEFAULT_CONCURRENCY = 5;
/**
 * Parse a successful response as JSON. A 200 with a non-JSON body (an
 * HTML error page from a proxy or CDN, an empty body) rejects with a
 * clear error naming the path and status instead of a bare SyntaxError
 * that says nothing about which request failed.
 */
export async function parseJsonResponse(res, path) {
    try {
        return (await res.json());
    }
    catch {
        const contentType = res.headers.get('content-type');
        throw new Error(`GitHub API returned a non-JSON response for ${path} (status ${res.status}`
            + `${contentType ? `, content-type ${contentType}` : ''}). `
            + 'The API may be returning an error page; check your network connection and token.');
    }
}
/**
 * Wrap a fetch failure (DNS, refused connection, TLS, ...) with the
 * path and a hint, keeping the original error as the cause. TimeoutError
 * is handled by the caller before this is reached.
 */
export function wrapFetchError(err, path) {
    const detail = err instanceof Error && err.message ? err.message : String(err);
    return new Error(`GitHub API request failed for ${path}: ${detail}. `
        + 'Check your network connection and that the GitHub API is reachable.', { cause: err });
}
/**
 * True when err is a GitHub API rate-limit error (see rateLimitError).
 * Callers that degrade gracefully on other failures (health's search
 * fallback) must not swallow these: a rate limit is transient and
 * actionable, unlike a 422 for a repo the search API refuses.
 */
export function isRateLimitError(err) {
    return err instanceof Error && err.message.startsWith('GitHub API rate limit hit');
}
/** Timeout precedence: explicit constructor option, then
 *  MAINTAINER_KIT_TIMEOUT_MS, then the 30s default. Non-finite or
 *  non-positive values fall through to the next source. */
function resolveTimeoutMs(explicit) {
    if (explicit !== undefined && Number.isFinite(explicit) && explicit > 0)
        return explicit;
    const raw = process.env.MAINTAINER_KIT_TIMEOUT_MS;
    if (raw !== undefined) {
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0)
            return n;
    }
    return DEFAULT_TIMEOUT_MS;
}
/**
 * Run `fn` over `items` with at most `limit` tasks in flight at once
 * (default 5), returning results in input order. The first rejection
 * stops new work from starting and rejects the whole call; work already
 * in flight is left to finish. A non-positive or non-finite limit is
 * treated as 1.
 */
export async function mapWithConcurrency(items, limit = DEFAULT_CONCURRENCY, fn) {
    const results = new Array(items.length);
    const parsed = Number.isFinite(limit) ? Math.floor(limit) : DEFAULT_CONCURRENCY;
    const effective = Math.max(1, parsed);
    let next = 0;
    let failed = false;
    async function worker() {
        while (!failed && next < items.length) {
            const index = next;
            next += 1;
            try {
                results[index] = await fn(items[index], index);
            }
            catch (err) {
                failed = true;
                throw err;
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(effective, items.length) }, () => worker()));
    return results;
}
/** Token precedence: explicit flag, then GITHUB_TOKEN, then GH_TOKEN.
 *  An empty flag/env value falls through to the next source. */
export function resolveToken(flagToken) {
    return flagToken || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
}
function cacheTtlMs() {
    const raw = process.env.MAINTAINER_KIT_CACHE_TTL_MS;
    if (raw !== undefined) {
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0)
            return n;
    }
    return DEFAULT_CACHE_TTL_MS;
}
function cacheFile(cacheDir, key) {
    const hash = createHash('sha256').update(key).digest('hex');
    return path.join(cacheDir, `${hash}.json`);
}
async function readCache(cacheDir, key) {
    try {
        const raw = await readFile(cacheFile(cacheDir, key), 'utf8');
        const entry = JSON.parse(raw);
        if (typeof entry.fetchedAt !== 'number' || Date.now() - entry.fetchedAt > cacheTtlMs()) {
            return undefined; // stale or malformed entry: refetch
        }
        return entry.data;
    }
    catch {
        return undefined; // no cache file, unreadable, or bad JSON: refetch
    }
}
async function writeCache(cacheDir, key, data) {
    try {
        await mkdir(cacheDir, { recursive: true });
        await writeFile(cacheFile(cacheDir, key), JSON.stringify({ fetchedAt: Date.now(), data }), 'utf8');
    }
    catch {
        // Cache is best-effort; a failed write must never break the request.
    }
}
/** Build a clear, actionable error for a rate-limited response. */
function rateLimitError(res, path) {
    const reset = res.headers.get('x-ratelimit-reset');
    const remaining = res.headers.get('x-ratelimit-remaining');
    const retryAfter = res.headers.get('retry-after');
    const parts = [`GitHub API rate limit hit (${res.status}) for ${path}.`];
    if (reset) {
        const resetDate = new Date(Number(reset) * 1000);
        if (!Number.isNaN(resetDate.getTime())) {
            parts.push(`Rate limit resets at ${resetDate.toISOString()}.`);
        }
    }
    else if (retryAfter) {
        parts.push(`Retry after ${retryAfter}s.`);
    }
    if (remaining === '0')
        parts.push('No requests remaining in this window.');
    parts.push('Set a GitHub token via --token or GITHUB_TOKEN to raise the limit.');
    return new Error(parts.join(' '));
}
export class GitHub {
    token;
    /** Resolved per-request timeout in milliseconds. */
    timeoutMs;
    baseUrl;
    constructor(token, options = {}) {
        this.token = token;
        this.timeoutMs = resolveTimeoutMs(options.timeoutMs);
        this.baseUrl = options.baseUrl ?? BASE;
    }
    /** API base URL this instance talks to (default https://api.github.com).
     *  Comment posting (pr-comment.ts) reads this so a custom base URL
     *  (GitHub Enterprise, test server) applies to writes too. */
    get apiBaseUrl() {
        return this.baseUrl;
    }
    /**
     * fetch with the instance timeout. A timed-out request rejects with a
     * clear error naming the path and the env var that controls the
     * timeout; any other fetch failure (DNS, refused connection, ...)
     * is wrapped with the path and a hint instead of surfacing a bare
     * "fetch failed" that says nothing about which request failed.
     */
    async fetchWithTimeout(url, init, path) {
        try {
            return await fetch(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
        }
        catch (err) {
            if (err instanceof Error && err.name === 'TimeoutError') {
                throw new Error(`GitHub API request timed out after ${this.timeoutMs}ms for ${path} (set MAINTAINER_KIT_TIMEOUT_MS to change it)`);
            }
            throw wrapFetchError(err, path);
        }
    }
    headers(extra = {}, tokenOverride) {
        const headers = {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'maintainer-kit',
            'X-GitHub-Api-Version': '2022-11-28',
            ...extra,
        };
        // A per-call token (the resolved write token) wins over the
        // instance token: write helpers resolve explicit > instance > env,
        // and the resolved token must be the one the request carries. Without
        // this, an explicit or env-only token was checked but never sent on
        // PATCH/POST, so the write went out unauthenticated and failed 401.
        const token = tokenOverride ?? this.token;
        if (token)
            headers.Authorization = `Bearer ${token}`;
        return headers;
    }
    /**
     * Throw a rate-limit error for a real rate-limit response, or a generic
     * API error otherwise. GitHub sends x-ratelimit-* headers on *every*
     * response, so a 403 alone (or with a non-zero remaining count) is not
     * a rate limit — e.g. insufficient token scope is also a 403. Only a
     * 429, a 403 with no requests remaining, or a 403/429 with a
     * retry-after counts as rate-limited.
     */
    async throwForError(res, path) {
        const remaining = res.headers.get('x-ratelimit-remaining');
        const retryAfter = res.headers.get('retry-after');
        const rateLimited = res.status === 429
            || (res.status === 403 && (remaining === '0' || retryAfter !== null));
        if (rateLimited) {
            // Rate limit: never retry silently — surface the reset time instead.
            throw rateLimitError(res, path);
        }
        const text = await res.text();
        throw new Error(`GitHub API ${res.status} for ${path}: ${text.slice(0, 200)}`);
    }
    /**
     * Cache key for a path. Includes a hash of the base URL and a hash of
     * the token (or 'anon') so a response fetched from one API host or
     * with one token is never served to a run using a different host or
     * token (or none) — e.g. private-repo data leaking into an
     * unauthenticated run that shares the cache directory, or a GitHub
     * Enterprise response served for an api.github.com request. Only the
     * hashes are used, never the token itself.
     */
    cacheKey(path) {
        const baseHash = createHash('sha256').update(this.baseUrl).digest('hex').slice(0, 16);
        const tokenHash = this.token
            ? createHash('sha256').update(this.token).digest('hex').slice(0, 16)
            : 'anon';
        return `${baseHash}:${tokenHash}:${path}`;
    }
    async get(path) {
        const cacheDir = process.env.MAINTAINER_KIT_CACHE_DIR;
        if (cacheDir) {
            const cached = await readCache(cacheDir, this.cacheKey(path));
            if (cached !== undefined)
                return cached;
        }
        const res = await this.fetchWithTimeout(`${this.baseUrl}${path}`, { headers: this.headers() }, path);
        if (!res.ok)
            await this.throwForError(res, path);
        const data = await parseJsonResponse(res, path);
        if (cacheDir)
            await writeCache(cacheDir, this.cacheKey(path), data);
        return data;
    }
    /**
     * PATCH with an optional per-call token override (see headers):
     * write helpers pass the resolved write token so the request carries
     * exactly the token that was checked, not just the instance token.
     */
    async patch(path, body, token) {
        const res = await this.fetchWithTimeout(`${this.baseUrl}${path}`, {
            method: 'PATCH',
            headers: this.headers({ 'Content-Type': 'application/json' }, token),
            body: JSON.stringify(body),
        }, path);
        if (!res.ok)
            await this.throwForError(res, path);
        return parseJsonResponse(res, path);
    }
    /**
     * POST with an optional per-call token override (see headers).
     */
    async post(path, body, token) {
        const res = await this.fetchWithTimeout(`${this.baseUrl}${path}`, {
            method: 'POST',
            headers: this.headers({ 'Content-Type': 'application/json' }, token),
            body: JSON.stringify(body),
        }, path);
        if (!res.ok)
            await this.throwForError(res, path);
        return parseJsonResponse(res, path);
    }
    /**
     * Run a GitHub GraphQL query (built-in fetch, no dependency). The
     * GraphQL API always requires a token: the call fails fast without
     * one, before any request. A 200 with an `errors` array rejects with
     * the first error message; a rate-limit error is reported the same
     * way as the REST client's (so isRateLimitError recognises it).
     * The endpoint is the instance base URL plus /graphql, so a custom
     * base URL (test server, GitHub Enterprise) applies here too.
     */
    async graphql(query, variables) {
        const path = '/graphql';
        if (!this.token) {
            throw new Error('GitHub GraphQL needs a token: pass --token <token> or set GITHUB_TOKEN (or GH_TOKEN). The GraphQL API does not accept unauthenticated requests.');
        }
        const res = await this.fetchWithTimeout(`${this.baseUrl}${path}`, {
            method: 'POST',
            headers: this.headers({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ query, variables }),
        }, path);
        if (!res.ok)
            await this.throwForError(res, path);
        const body = await parseJsonResponse(res, path);
        if (body.errors && body.errors.length > 0) {
            const message = body.errors[0].message;
            if (/rate limit/i.test(message)) {
                throw new Error(`GitHub API rate limit hit for ${path}: ${message}. Set a GitHub token via --token or GITHUB_TOKEN to raise the limit.`);
            }
            throw new Error(`GitHub GraphQL error for ${path}: ${message}`);
        }
        if (body.data === undefined) {
            throw new Error(`GitHub GraphQL returned no data for ${path}.`);
        }
        return body.data;
    }
    /**
     * Fetch every page of a list endpoint. `pathWithoutPage` is the path
     * without any page parameter (it may already carry other query params);
     * pages of 100 are followed until a short page. `maxPages` caps the
     * walk (default: unlimited).
     */
    async getAll(pathWithoutPage, maxPages) {
        const sep = pathWithoutPage.includes('?') ? '&' : '?';
        const out = [];
        let page = 1;
        for (;;) {
            const batch = await this.get(`${pathWithoutPage}${sep}per_page=${PAGE_SIZE}&page=${page}`);
            out.push(...batch);
            if (batch.length < PAGE_SIZE)
                break;
            page += 1;
            if (maxPages !== undefined && page > maxPages)
                break;
        }
        return out;
    }
    pull(owner, repo, n) {
        return this.get(`/repos/${owner}/${repo}/pulls/${n}`);
    }
    pullFiles(owner, repo, n) {
        return this.getAll(`/repos/${owner}/${repo}/pulls/${n}/files`);
    }
    /**
     * Open issues (not PRs). Capped at 10 pages / 1000 items: GitHub's
     * issues endpoint rejects page-based pagination past page 10 for
     * large datasets (422), so triage/stale work on the 1000 most
     * recently updated open issues.
     */
    async openIssues(owner, repo) {
        const all = await this.getAll(`/repos/${owner}/${repo}/issues?state=open`, 10);
        return all.filter((i) => !i.pull_request);
    }
    /** Open pull requests, oldest first. Same 10-page / 1000-item cap. */
    async openPulls(owner, repo) {
        return this.getAll(`/repos/${owner}/${repo}/pulls?state=open&sort=updated&direction=asc`, 10);
    }
    /**
     * Resolve a tag to its commit date (ISO), or null when the tag is
     * unknown. Annotated tags point at a tag object, not a commit, so the
     * tag object is dereferenced first via /git/tags/{sha}.
     */
    async tagCommitDate(owner, repo, tag) {
        try {
            const ref = await this.get(`/repos/${owner}/${repo}/git/ref/tags/${encodeURIComponent(tag)}`);
            let sha = ref.object.sha;
            if (ref.object.type === 'tag') {
                const tagObj = await this.get(`/repos/${owner}/${repo}/git/tags/${sha}`);
                sha = tagObj.object.sha;
            }
            // NOTE: the git-database /git/commits endpoint returns the committer
            // at the TOP level (commit.committer is the /repos/.../commits
            // shape); reading a nested `commit` here is always undefined.
            const commit = await this.get(`/repos/${owner}/${repo}/git/commits/${sha}`);
            return commit.committer.date;
        }
        catch {
            return null; // unknown tag: callers fall back to all merged PRs
        }
    }
    /** Merged PRs, newest first. If sinceTag is given, only PRs merged after the tag's date. */
    async mergedPulls(owner, repo, sinceTag) {
        let sinceMs = null;
        if (sinceTag) {
            const date = await this.tagCommitDate(owner, repo, sinceTag);
            if (date) {
                const ms = new Date(date).getTime();
                sinceMs = Number.isNaN(ms) ? null : ms;
            }
        }
        // Cap at 500 closed PRs (5 pages).
        const batch = await this.getAll(`/repos/${owner}/${repo}/pulls?state=closed&sort=updated&direction=desc`, 5);
        // Compare as instants, not strings: ISO timestamps with different
        // precision ("...00Z" vs "...00.000Z") do not order correctly as
        // strings, and a PR merged at exactly the tag instant must not be
        // counted as merged after it.
        return batch.filter((pr) => {
            if (!pr.merged_at)
                return false;
            if (sinceMs === null)
                return true;
            const mergedMs = new Date(pr.merged_at).getTime();
            return !Number.isNaN(mergedMs) && mergedMs > sinceMs;
        });
    }
    /** Recent committers on a file path, excluding one login. Used to suggest reviewers. */
    async recentCommitters(owner, repo, path, exclude) {
        try {
            const commits = await this.get(`/repos/${owner}/${repo}/commits?path=${encodeURIComponent(path)}&per_page=5`);
            const seen = new Set();
            for (const c of commits) {
                const login = c.author?.login;
                if (login && login !== exclude)
                    seen.add(login);
            }
            return [...seen];
        }
        catch {
            return [];
        }
    }
    /** Commits on the repo, newest first, capped at 300. `since` is an ISO date. */
    async listCommits(owner, repo, since) {
        const query = since ? `?since=${encodeURIComponent(since)}` : '';
        const all = await this.getAll(`/repos/${owner}/${repo}/commits${query}`, 3);
        return all.slice(0, 300);
    }
    /** Reviews on a PR, oldest first. Used by the review queue. */
    listReviews(owner, repo, n) {
        return this.getAll(`/repos/${owner}/${repo}/pulls/${n}/reviews`);
    }
    /**
     * Combined check status for a commit SHA (the /status endpoint, not
     * the check-runs endpoint, so it covers both commit statuses and
     * check runs via their rollup state). 'error' maps to 'failure';
     * any other unexpected state maps to 'unknown'. A 404/422 (no
     * status exists for the SHA) returns { state: 'unknown', total: 0 }
     * instead of throwing, so the review queue can rank the PR anyway.
     */
    async checkRuns(owner, repo, sha) {
        let res;
        try {
            res = await this.get(`/repos/${owner}/${repo}/commits/${sha}/status`);
        }
        catch (err) {
            if (err instanceof Error && /GitHub API (404|422)/.test(err.message)) {
                return { state: 'unknown', total: 0 };
            }
            throw err;
        }
        const state = res.state === 'error'
            ? 'failure'
            : res.state === 'pending' || res.state === 'success' || res.state === 'failure'
                ? res.state
                : 'unknown';
        return { state, total: Array.isArray(res.statuses) ? res.statuses.length : 0 };
    }
    /** Open milestones. Used by the milestone progress report. */
    listMilestones(owner, repo) {
        return this.getAll(`/repos/${owner}/${repo}/milestones?state=open`);
    }
    /** All labels on the repo. */
    listLabels(owner, repo) {
        return this.getAll(`/repos/${owner}/${repo}/labels`);
    }
    /** Create a label. */
    createLabel(owner, repo, label) {
        return this.post(`/repos/${owner}/${repo}/labels`, label);
    }
    /** Rename / recolor / re-describe a label, looked up by its current name. */
    updateLabel(owner, repo, currentName, label) {
        return this.patch(`/repos/${owner}/${repo}/labels/${encodeURIComponent(currentName)}`, label);
    }
    /** Repo metadata for dashboard headers. */
    getRepo(owner, repo) {
        return this.get(`/repos/${owner}/${repo}`);
    }
}
export function parseRepoSlug(slug) {
    const m = slug.match(/^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
    if (!m)
        throw new Error(`Not a repo slug or GitHub URL: ${slug}`);
    return { owner: m[1], repo: m[2] };
}
