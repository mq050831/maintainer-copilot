/**
 * Maintainer Copilot web server. Zero runtime dependencies.
 *
 * GET  /              the single-page app
 * POST /api/analyze   { repoUrl, demo? } -> { repo, demo, plan, summary,
 *                     summarySource, summaryModel, summaryLatencyMs,
 *                     generatedAt }
 *
 * The analysis path runs the local maintainer-kit CLI and parses its real
 * JSON output. Demo mode runs the CLI's offline fixtures and the response
 * is labelled demo: true; demo data is never presented as real results.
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
import { RateLimitError, runAnalysis } from "./kit.js";
import { buildPlan, releaseNotesMarkdown } from "./plan.js";
import { summarizeWithProvider } from "./summarize.js";
import { createNebiusProvider } from "./nebius.js";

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

interface CacheEntry {
  storedAt: number;
  payload: Record<string, unknown>;
}

const cache = new Map<string, CacheEntry>();

export function clearCache(): void {
  cache.clear();
}

export async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      const html = await readFile(resolve(PUBLIC_DIR, "index.html"), "utf-8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "POST" && req.url === "/api/analyze") {
      const body = await readBody(req);
      const parsed = JSON.parse(body) as { repoUrl?: unknown; demo?: unknown };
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
      const hit = cache.get(cacheKey);
      if (hit && Date.now() - hit.storedAt < CACHE_TTL_MS) {
        sendJson(res, 200, { ...hit.payload, cached: true });
        return;
      }
      const outputs = await runAnalysis(slug, { demo });
      const plan = buildPlan(slug, outputs);
      const summary = await summarizeWithProvider(plan, createNebiusProvider());
      const payload = {
        repo: slug,
        demo,
        cached: false,
        plan,
        releaseNotesDraft: releaseNotesMarkdown(outputs.releaseNotes),
        summary: summary.text,
        summarySource: summary.source,
        summaryModel: summary.model,
        summaryLatencyMs: summary.latencyMs,
        generatedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, { storedAt: Date.now(), payload });
      sendJson(res, 200, payload);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    if (error instanceof RateLimitError) {
      sendJson(res, 429, {
        error:
          "This page runs without a GitHub token, so it shares GitHub's unauthenticated quota of 60 requests per hour across everyone using it, and one analysis uses several. That quota is used up right now. Options: try Demo mode (offline, always works), wait a few minutes and retry, or try a smaller repo. If you run this app yourself, setting a GITHUB_TOKEN environment variable raises the quota to 5,000 requests per hour.",
        rateLimited: true,
      });
      return;
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    const status = /Could not parse|repoUrl is required/.test(message) ? 400 : 500;
    sendJson(res, status, { error: message });
  }
}

export function createApp() {
  return createServer(handleRequest);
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
  const app = createApp();
  app.listen(port, () => {
    console.log(`Maintainer Copilot listening on http://localhost:${port}`);
  });
}
