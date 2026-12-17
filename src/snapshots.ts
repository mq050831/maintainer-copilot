/**
 * Preloaded example snapshots: real analyses of well-known repos,
 * generated ahead of time (scripts/generate-snapshots.mjs) and bundled
 * in snapshots/. They exist so a demo is not ruined when GitHub's
 * unauthenticated rate limit is exhausted (tester feedback, Dec 2026).
 *
 * A snapshot is never presented as live data: the server labels it
 * snapshot: true with its generation date, and the page shows that
 * label above the results.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Snapshot {
  /** owner/repo slug the analysis was run for. */
  repo: string;
  /** ISO timestamp of when the analysis actually ran. */
  generatedAt: string;
  /** "live" = real GitHub data; "demo-fixture" = offline fixture data. */
  source: "live" | "demo-fixture";
  /** The full /api/analyze payload captured at generation time. */
  payload: Record<string, unknown>;
}

export function defaultSnapshotsDir(): string {
  if (process.env.SNAPSHOTS_DIR) return process.env.SNAPSHOTS_DIR;
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "snapshots");
}

/**
 * Load every snapshot JSON in the directory, keyed by lowercased slug.
 * Missing directory or unreadable files yield an empty/partial map:
 * snapshots are a fallback, never a hard dependency.
 */
export function loadSnapshots(dir: string = defaultSnapshotsDir()): Map<string, Snapshot> {
  const snapshots = new Map<string, Snapshot>();
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return snapshots;
  }
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(readFileSync(resolve(dir, name), "utf-8")) as Snapshot;
      if (
        typeof parsed.repo === "string" &&
        typeof parsed.generatedAt === "string" &&
        parsed.payload &&
        typeof parsed.payload === "object"
      ) {
        snapshots.set(parsed.repo.toLowerCase(), parsed);
      }
    } catch {
      // Skip a malformed snapshot file rather than failing the server.
    }
  }
  return snapshots;
}

let bundled: Map<string, Snapshot> | null = null;

/** Bundled snapshots, loaded once per process. */
export function bundledSnapshots(): Map<string, Snapshot> {
  if (!bundled) bundled = loadSnapshots();
  return bundled;
}
