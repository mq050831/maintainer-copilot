/**
 * Maintainer Copilot web server. Zero runtime dependencies.
 *
 * GET  /              the single-page app
 * POST /api/analyze   { repoUrl, demo?, snapshot? } -> { repo, demo,
 *                     cached, stale, snapshot, cachedAt, notice, plan,
 *                     summary, summarySource, summaryModel,
 *                     summaryLatencyMs, generatedAt }
 *
 * The analysis path runs the local maintainer-kit CLI and parses its real
 * JSON output. Demo mode runs the CLI's offline fixtures and the response
 * is labelled demo: true; demo data is never presented as real results.
 *
 * Rate-limit resilience (tester feedback: a live facebook/react run hit
 * GitHub's unauthenticated quota mid-demo):
 * - Fresh cache: repeat views within 15 minutes are served from memory,
 *   labelled cached: true.
 * - Stale-if-error: the last successful analysis per repo is kept for
 *   24 hours. If a fresh run fails, the stale result is served instead
 *   of an error, labelled stale: true with cachedAt and a notice.
 * - Preloaded snapshots: bundled example analyses (snapshots/) for a
 *   few well-known repos. On a rate limit with no stale cache, the
 *   snapshot is served labelled snapshot: true with its generation
 *   date. { snapshot: true } requests one directly ("Try a preloaded
 *   example" on the page).
 * Stale and snapshot data are never presented as live.
 *
 * Summary: when NEBIUS_API_KEY is set, the summary is written by a
 * Nebius Token Factory model and labelled summarySource "nebius" with
 * the model id. Otherwise, or if that call fails, the rule-based
 * summary is returned and labelled "rule-based".
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRepoUrl, repoSlug } from "./parseRepo.js";
import { RateLimitError, runAnalysis, type KitOutputs } from "./kit.js";
import { buildPlan, releaseNotesMarkdown } from "./plan.js";
import { summarizeWithProvider } from "./summarize.js";
import { createNebiusProvider } from "./nebius.js";
import { bundledSnapshots, type Snapshot } from "./snapshots.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(HERE, "..", "public");
const MAX_BODY_BYTES = 64 * 1024;

/**
 * Per-repo result cache. A full analysis is several maintainer-kit runs
 * against the GitHub API, and unauthenticated GitHub allows only 60
 * requests per hour, so repeat views of the same repo within 15
 * minutes are served from memory and labelled cached: true.
 */
export const CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * How long the last successful analysis is kept for stale-if-error
 * fallback after the fresh TTL expires.
 */
export const STALE_TTL_MS = 24 * 60 * 60 * 1000;

interface CacheEntry {
  storedAt: number;
  payload: Record<string, unknown>;
}

export interface ServerDeps {
  /** Injectable for tests; defaults to the real maintainer-kit runner. */
  runAnalysisFn?: (repo: string, options: { demo?: boolean }) => Promise<KitOutputs>;
  /** Injectable for tests; defaults to the bundled snapshots. */
  snapshots?: Map<string, Snapshot>;
  /** Injectable clock for tests. */
  now?: () => number;
  /** Injectable cache for tests; defaults to a per-app map. */
  cache?: Map<string, CacheEntry>;
}

const sharedCache = new Map<string, CacheEntry>();

export function clearCache(): void {
  sharedCache.clear();
}

function staleNotice(cachedAtIso: string, rateLimited: boolean): string {
  return rateLimited
    ? `Showing a cached result from ${cachedAtIso} — GitHub rate limit reached, live data will refresh later.`
    : `Showing a cached result from ${cachedAtIso} — the live analysis failed, live data will refresh later.`;
}

function snapshotNotice(snapshot: Snapshot, rateLimited: boolean): string {
  const date = snapshot.generatedAt.slice(0, 10);
  return rateLimited
    ? `Preloaded example snapshot generated on ${date} — GitHub rate limit reached, so this is not live data.`
    : `Preloaded example snapshot generated on ${date} — not live data.`;
}

function snapshotPayload(snapshot: Snapshot, rateLimited: boolean): Record<string, unknown> {
  return {
    ...snapshot.payload,
    cached: false,
    stale: false,
    snapshot: true,
    snapshotGeneratedAt: snapshot.generatedAt,
    snapshotSource: snapshot.source,
    cachedAt: null,
    rateLimited,
    notice: snapshotNotice(snapshot, rateLimited),
  };
}

export async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ServerDeps = {},
): Promise<void> {
  const now = deps.now ?? Date.now;
  const cache = deps.cache ?? sharedCache;
  const run = deps.runAnalysisFn ?? runAnalysis;
  // Fallback context, filled in once the repo is parsed, so the catch
  // block can serve stale/snapshot data instead of an error.
  let fallback: { slug: string; demo: boolean; cacheKey: string } | null = null;
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = await readFile(resolve(PUBLIC_DIR, "index.html"), "utf-8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "POST" && req.url === "/api/analyze") {
      const body = await readBody(req);
      const parsed = JSON.parse(body) as { repoUrl?: unknown; demo?: unknown; snapshot?: unknown };
      if (typeof parsed.repoUrl !== "string") {
        sendJson(res, 400, { error: "repoUrl is required" });
        return;
      }
      const ref = parseRepoUrl(parsed.repoUrl);
      if (!ref) {
        sendJson(res, 400, { error: "Could not parse a GitHub repo from that input. Use owner/repo or a github.com URL." });
        return;
      }
      const demo = parsed.demo === true;
      const slug = repoSlug(ref);
      const cacheKey = `${demo ? "demo" : "live"}:${slug.toLowerCase()}`;
      fallback = { slug, demo, cacheKey };

      if (parsed.snapshot === true && !demo) {
        const snapshot = (deps.snapshots ?? bundledSnapshots()).get(slug.toLowerCase());
        if (!snapshot) {
          sendJson(res, 404, { error: `No preloaded example snapshot for ${slug}.` });
          return;
        }
        sendJson(res, 200, snapshotPayload(snapshot, false));
        return;
      }

      const hit = cache.get(cacheKey);
      if (hit && now() - hit.storedAt < CACHE_TTL_MS) {
        sendJson(res, 200, {
          ...hit.payload,
          cached: true,
          stale: false,
          snapshot: false,
          cachedAt: new Date(hit.storedAt).toISOString(),
          notice: null,
        });
        return;
      }
      const outputs = await run(slug, { demo });
      const plan = buildPlan(slug, outputs);
      const summary = await summarizeWithProvider(plan, createNebiusProvider());
      const payload = {
        repo: slug,
        demo,
        cached: false,
        stale: false,
        snapshot: false,
        cachedAt: null,
        notice: null,
        plan,
        releaseNotesDraft: releaseNotesMarkdown(outputs.releaseNotes),
        summary: summary.text,
        summarySource: summary.source,
        summaryModel: summary.model,
        summaryLatencyMs: summary.latencyMs,
        generatedAt: new Date(now()).toISOString(),
      };
      cache.set(cacheKey, { storedAt: now(), payload });
      sendJson(res, 200, payload);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const rateLimited = error instanceof RateLimitError;
    // Stale-if-error: a labelled older result beats an error page,
    // especially mid-demo. Live analyses only; demo fixtures are
    // offline and do not need a fallback.
    if (fallback && !fallback.demo) {
      const hit = cache.get(fallback.cacheKey);
      if (hit && now() - hit.storedAt < STALE_TTL_MS) {
        const cachedAt = new Date(hit.storedAt).toISOString();
        sendJson(res, 200, {
          ...hit.payload,
          cached: true,
          stale: true,
          snapshot: false,
          cachedAt,
          rateLimited,
          notice: staleNotice(cachedAt, rateLimited),
        });
        return;
      }
      // No usable cache: a bundled preloaded snapshot for this repo,
      // clearly labelled with its generation date, beats a dead end
      // when the only problem is GitHub's quota.
      if (rateLimited) {
        const snapshot = (deps.snapshots ?? bundledSnapshots()).get(
          fallback.slug.toLowerCase(),
        );
        if (snapshot) {
          sendJson(res, 200, snapshotPayload(snapshot, true));
          return;
        }
      }
    }
    if (rateLimited) {
      sendJson(res, 429, {
        error:
          "This page runs without a GitHub token, so it shares GitHub's unauthenticated quota of 60 requests per hour across everyone using it, and one analysis uses several. That quota is used up right now. Options: try a preloaded example or Demo mode (offline, always works), wait a few minutes and retry, or try a smaller repo. If you run this app yourself, setting a GITHUB_TOKEN environment variable raises the quota to 5,000 requests per hour.",
        rateLimited: true,
      });
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    const status = /Could not parse|repoUrl is required/.test(message) ? 400 : 500;
    sendJson(res, status, { error: message });
  }
}

export function createApp(deps: ServerDeps = {}) {
  const appDeps: ServerDeps = { cache: new Map(), ...deps };
  return createServer((req, res) => {
    void handleRequest(req, res, appDeps);
  });
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolvePromise(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(HERE, "server.js");
if (isMain) {
  const port = Number(process.env.PORT ?? 3000);
  const app = createApp({ cache: sharedCache });
  app.listen(port, () => {
    console.log(`Maintainer Copilot listening on http://localhost:${port}`);
  });
}
