/**
 * Nebius Token Factory summary provider.
 *
 * When NEBIUS_API_KEY is set, the deterministic triage plan (already
 * computed locally by maintainer-kit) is sent as a compact digest to
 * Nebius Token Factory's OpenAI-compatible chat completions API, and
 * the model's reply becomes the summary, labelled as AI-written with
 * the model name. When no key is set, or the call fails or times out,
 * summarizeWithProvider falls back to the rule-based summary and labels
 * it as such. An AI summary is never fabricated.
 *
 * Environment:
 *   NEBIUS_API_KEY   required to enable; never stored in this repo
 *   NEBIUS_MODEL     optional model override
 *   NEBIUS_BASE_URL  optional API base override (default below)
 *
 * The default model is a cheap open model listed by Nebius. It has not
 * been verified against the live catalogue from here, because that
 * needs a key; if the id is wrong the call fails and the summary falls
 * back to rule-based instead of breaking the analysis.
 */

import type { TriagePlan } from "./plan.js";
import type { SummaryProvider } from "./summarize.js";

export const NEBIUS_DEFAULT_BASE_URL = "https://api.tokenfactory.nebius.com/v1";
export const NEBIUS_DEFAULT_MODEL = "Qwen/Qwen3-30B-A3B-Instruct-2507";

/**
 * Hard cap on one summary call. A full analysis is several CLI runs
 * against the GitHub API plus this call, and the deployed function has
 * a 60s limit, so 15s leaves comfortable headroom.
 */
export const NEBIUS_TIMEOUT_MS = 15_000;

type FetchFn = typeof fetch;

export interface NebiusOptions {
  fetchFn?: FetchFn;
  timeoutMs?: number;
}

/**
 * Compact digest of the plan for the model: counts, health, and the
 * top items by title only. No issue or PR bodies, no tokens, nothing
 * beyond what the page already shows.
 */
export function planDigest(plan: TriagePlan): Record<string, unknown> {
  return {
    repo: plan.repo,
    healthScore: plan.healthScore,
    counts: plan.counts,
    topIssues: plan.prioritised.slice(0, 8).map((i) => ({
      number: i.number,
      title: i.title,
      priority: i.priority,
    })),
    staleIssues: plan.staleIssues.slice(0, 5).map((s) => ({
      number: s.number,
      title: s.title,
      daysStale: s.daysStale,
    })),
    stalePRs: plan.stalePRs.slice(0, 5).map((s) => ({
      number: s.number,
      title: s.title,
      daysStale: s.daysStale,
    })),
    duplicateGroups: plan.duplicates.slice(0, 5).map((d) => ({
      number: d.number,
      title: d.title,
      duplicates: d.duplicates,
    })),
    reviewQueue: plan.reviewQueue.slice(0, 5).map((p) => ({
      number: p.number,
      title: p.title,
      author: p.author,
      score: p.score,
      reasons: p.reasons,
    })),
    goodFirstIssues: plan.goodFirstIssues.slice(0, 5).map((i) => ({
      number: i.number,
      title: i.title,
      score: i.score,
    })),
    topContributors: plan.contributors.slice(0, 5).map((c) => ({
      login: c.login,
      commits: c.commits,
    })),
    releaseNotesVersion: plan.releaseNotes.version,
  };
}

/**
 * Short error category from a failed response body, for logs only.
 * OpenAI-compatible APIs return { error: { type, code, message } };
 * take the first of type/code/message, cap the length, and strip the
 * API key if the body somehow echoes it. The key and the request
 * digest are never logged.
 */
async function errorCategory(res: Response, apiKey: string): Promise<string> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    return "";
  }
  let category = "";
  try {
    const parsed = JSON.parse(raw) as {
      error?: { type?: unknown; code?: unknown; message?: unknown } | string;
    };
    if (typeof parsed.error === "string") {
      category = parsed.error;
    } else if (parsed.error) {
      for (const field of [parsed.error.type, parsed.error.code, parsed.error.message]) {
        if (typeof field === "string" && field.trim() !== "") {
          category = field.trim();
          break;
        }
      }
    }
  } catch {
    category = raw.trim();
  }
  if (apiKey) category = category.split(apiKey).join("[redacted]");
  return category.replace(/\s+/g, " ").slice(0, 160);
}

const SYSTEM_PROMPT =
  "You are a maintainer assistant. You are given a deterministic triage plan for a GitHub " +
  "repository as JSON. Write a short plain-language summary (3 to 5 sentences) telling a solo " +
  "maintainer what to do first and why. Use only facts present in the JSON; never invent issue " +
  "numbers, titles, counts, or people. Plain text only, no markdown, no bullet lists.";

/**
 * Build the Nebius provider from the environment, or return undefined
 * when no API key is configured (the rule-based summary then applies).
 */
export function createNebiusProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: NebiusOptions = {},
): SummaryProvider | undefined {
  const apiKey = env.NEBIUS_API_KEY?.trim();
  if (!apiKey) return undefined;
  const model = env.NEBIUS_MODEL?.trim() || NEBIUS_DEFAULT_MODEL;
  const baseUrl = (env.NEBIUS_BASE_URL?.trim() || NEBIUS_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? NEBIUS_TIMEOUT_MS;

  return {
    source: "nebius",
    model,
    async run(plan: TriagePlan): Promise<string> {
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: JSON.stringify(planDigest(plan)) },
          ],
          temperature: 0.3,
          max_tokens: 300,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const category = await errorCategory(res, apiKey);
        throw new Error(
          `Nebius Token Factory returned HTTP ${res.status}${category ? ` (${category})` : ""}`,
        );
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new Error("Nebius Token Factory returned an empty summary");
      }
      return content.trim();
    },
  };
}
