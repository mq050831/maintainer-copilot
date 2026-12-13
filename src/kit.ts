/**
 * Run the local maintainer-kit CLI and parse its --json output.
 *
 * The CLI is invoked as a subprocess with `node <cli.js> <command> ...`.
 * It is never modified: this file only reads its JSON output.
 *
 * Token: the CLI reads GITHUB_TOKEN (or GH_TOKEN) from the environment.
 * Without a token it still works on public repos within GitHub's
 * unauthenticated rate limit (60 requests/hour). No token is stored here.
 *
 * Demo mode: when demo is true, the CLI runs its built-in offline
 * fixtures (`maintainer-kit demo <command> --json`) against the fictional
 * repo demo/maintainer-kit. Demo output is always labelled as demo by
 * the caller and is never mixed with real results.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function defaultCliPath(): string {
  if (process.env.MAINTAINER_KIT_CLI) return process.env.MAINTAINER_KIT_CLI;
  // Default: the vendored maintainer-kit copy shipped with this project
  // (see vendor/maintainer-kit/VENDOR.md), so the app is self-contained.
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "vendor", "maintainer-kit", "dist", "cli.js");
}

/**
 * Working directory for CLI runs. maintainer-kit resolves
 * .maintainerkit.json upward from the cwd, so pinning the cwd to this
 * project's root makes thresholds deterministic no matter where the
 * server was started from. This project ships its own
 * .maintainerkit.json (stale after 60 days for issues, 30 for PRs).
 */
export function kitWorkingDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..");
}

export interface KitRunOptions {
  demo?: boolean;
  timeoutMs?: number;
}

const TIMEOUT_MS = 120_000;

/**
 * GitHub rate limit, surfaced as its own error type so the server can
 * answer 429 with a plain explanation instead of a generic 500.
 * maintainer-kit phrases these errors "GitHub API rate limit hit ...".
 */
export class RateLimitError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "RateLimitError";
  }
}

export function isRateLimitMessage(message: string): boolean {
  return /rate limit/i.test(message);
}

function runNode(args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      process.execPath,
      args,
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: process.env, cwd: kitWorkingDir() },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || "").trim() || error.message;
          if (isRateLimitMessage(detail)) {
            reject(new RateLimitError(detail));
            return;
          }
          reject(new Error(`maintainer-kit failed: ${detail}`));
          return;
        }
        resolvePromise(stdout);
      },
    );
  });
}

export async function runKitJson<T>(
  command: string,
  repo: string,
  options: KitRunOptions = {},
  extraArgs: string[] = [],
): Promise<T> {
  const cli = defaultCliPath();
  if (!existsSync(cli)) {
    throw new Error(
      `maintainer-kit CLI not found at ${cli}. Build it first (cd to the maintainer-kit checkout, npm install, npm run build), or set MAINTAINER_KIT_CLI to its dist/cli.js.`,
    );
  }
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const args = options.demo
    ? [cli, "demo", command, ...extraArgs, "--json"]
    : [cli, command, repo, ...extraArgs, "--json"];
  const stdout = await runNode(args, timeoutMs);
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new Error(`maintainer-kit returned output that is not JSON for ${command}: ${stdout.slice(0, 200)}`);
  }
}

/** Raw JSON shapes returned by maintainer-kit --json (see its README). */
/** One likely-duplicate match, as maintainer-kit triage reports it. */
export interface DuplicateRef {
  number: number;
  title: string;
  /** Title similarity, 0 to 1. */
  score: number;
}

export interface TriageResult {
  number: number;
  title: string;
  labels: string[];
  priority: string;
  reason: string;
  changes: string[];
  duplicates: DuplicateRef[];
  closedAsDuplicate: { of: number; score: number; commentUrl: string } | null;
}

export interface TriageOutput {
  repo: string;
  applied: boolean;
  results: TriageResult[];
}

export interface StaleItem {
  number: number;
  title: string;
  daysStale: number;
}

export interface StaleOutput {
  issues: StaleItem[];
  prs: StaleItem[];
  daysIssue: number;
  daysPR: number;
}

export interface ReleaseNotesOutput {
  version: string;
  features: string[];
  fixes: string[];
  docs: string[];
  other: string[];
  breaking: string[];
  contributors: string[];
  firstTimers: string[];
  compareUrl?: string;
}

export interface HealthOutput {
  score: number;
  areas: Record<string, { score: number; max: number; notes: string[] }>;
  topContributorShare: number;
  busFactorRisk: boolean;
  inputs: Record<string, unknown>;
}

export interface ReviewQueueItem {
  number: number;
  title: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviews: unknown[];
  checks: { state: string; total: number };
  score: number;
  reasons: string[];
}

export interface ReviewQueueOutput {
  repo: string;
  limit: number;
  queue: ReviewQueueItem[];
}

export interface FirstIssueItem {
  number: number;
  title: string;
  score: number;
  reasons: string[];
}

export interface FirstIssueOutput {
  repo: string;
  limit: number;
  issues: FirstIssueItem[];
}

export interface ContributorItem {
  login: string;
  commits: number;
  firstSeen: string;
  lastSeen: string;
}

export interface ContributorsOutput {
  repo: string;
  since: string | null;
  window: string;
  contributors: ContributorItem[];
}

export interface KitOutputs {
  triage: TriageOutput;
  stale: StaleOutput;
  releaseNotes: ReleaseNotesOutput;
  health: HealthOutput;
  /** Null when the review-queue run failed; the plan labels it unavailable. */
  reviewQueue: ReviewQueueOutput | null;
  /** Null when the first-issue run failed; labelled unavailable, not empty. */
  firstIssues: FirstIssueOutput | null;
  /** Null when the contributors run failed; labelled unavailable, not empty. */
  contributors: ContributorsOutput | null;
}

/**
 * How many PRs review-queue scores in detail. Each one is a per-PR
 * GitHub API fetch, and unauthenticated GitHub allows 60 requests per
 * hour, so the queue is capped well below the CLI default of 30.
 */
export const REVIEW_QUEUE_LIMIT = 10;

/** Good-first-issue candidates scored and shown; the CLI default is 10. */
export const FIRST_ISSUE_LIMIT = 10;

/**
 * Run the read-only commands the triage plan is built from.
 *
 * review-queue, first-issue, and contributors are best-effort:
 * review-queue makes the most API calls, so on a busy repo it is the
 * likeliest to hit the rate limit. If a best-effort run fails, the
 * rest of the plan still stands and that section is labelled
 * unavailable rather than shown as empty.
 */
export async function runAnalysis(repo: string, options: KitRunOptions = {}): Promise<KitOutputs> {
  const [triage, stale, releaseNotes, health, reviewQueue, firstIssues, contributors] =
    await Promise.all([
      runKitJson<TriageOutput>("triage", repo, options),
      runKitJson<StaleOutput>("stale", repo, options),
      runKitJson<ReleaseNotesOutput>("release-notes", repo, options),
      runKitJson<HealthOutput>("health", repo, options),
      runKitJson<ReviewQueueOutput>("review-queue", repo, options, [
        "--limit",
        String(REVIEW_QUEUE_LIMIT),
      ]).catch(() => null),
      runKitJson<FirstIssueOutput>("first-issue", repo, options, [
        "--limit",
        String(FIRST_ISSUE_LIMIT),
      ]).catch(() => null),
      runKitJson<ContributorsOutput>("contributors", repo, options).catch(() => null),
    ]);
  return { triage, stale, releaseNotes, health, reviewQueue, firstIssues, contributors };
}
