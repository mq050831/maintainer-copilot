/**
 * Turn maintainer-kit JSON output into a prioritised triage plan.
 *
 * Pure mapping, no network: given the command outputs, produce the
 * plan the web page renders. Priority order is P0, P1, P2, P3, then
 * unprioritised items.
 */

import type {
  ContributorItem,
  DuplicateRef,
  FirstIssueItem,
  HealthOutput,
  KitOutputs,
  ReleaseNotesOutput,
  ReviewQueueItem,
  StaleItem,
  StaleOutput,
  TriageResult,
} from "./kit.js";

export type Priority = "P0" | "P1" | "P2" | "P3" | "P?";

export interface PlanItem {
  kind: "issue";
  number: number;
  title: string;
  priority: Priority;
  reason: string;
  labels: string[];
}

export interface DuplicateGroup {
  number: number;
  title: string;
  /** Likely duplicates with their titles and similarity scores. */
  duplicates: DuplicateRef[];
}

export interface TriagePlan {
  repo: string;
  healthScore: number;
  counts: {
    openIssues: number;
    p0: number;
    p1: number;
    staleIssues: number;
    stalePRs: number;
    duplicateGroups: number;
    /** PRs in the review queue; 0 when the queue is unavailable. */
    openPRs: number;
  };
  prioritised: PlanItem[];
  staleIssues: StaleItem[];
  stalePRs: StaleItem[];
  duplicates: DuplicateGroup[];
  /** Open PRs ordered by review urgency score, highest first. */
  reviewQueue: ReviewQueueItem[];
  /** False when the review-queue run failed; the queue is then unknown, not empty. */
  reviewQueueAvailable: boolean;
  /** Good-first-issue candidates, best score first. */
  goodFirstIssues: FirstIssueItem[];
  /** False when the first-issue run failed; then unknown, not empty. */
  goodFirstIssuesAvailable: boolean;
  /** Top contributors by commits in the window below, most first. */
  contributors: ContributorItem[];
  /** False when the contributors run failed; then unknown, not empty. */
  contributorsAvailable: boolean;
  /** Window the contributor counts cover, as the CLI phrases it. */
  contributorWindow: string | null;
  releaseNotes: ReleaseNotesOutput;
  health: HealthOutput;
}

/** Contributor highlights shown; the full list can be long on busy repos. */
export const CONTRIBUTOR_HIGHLIGHTS = 10;

const PRIORITY_ORDER: Priority[] = ["P0", "P1", "P2", "P3", "P?"];

function asPriority(value: string): Priority {
  return (PRIORITY_ORDER as string[]).includes(value) ? (value as Priority) : "P?";
}

export function buildPlan(repo: string, outputs: KitOutputs): TriagePlan {
  const prioritised: PlanItem[] = outputs.triage.results.map((r: TriageResult) => ({
    kind: "issue" as const,
    number: r.number,
    title: r.title,
    priority: asPriority(r.priority),
    reason: r.reason,
    labels: r.labels,
  }));
  prioritised.sort(
    (a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || a.number - b.number,
  );

  const stale: StaleOutput = outputs.stale;
  const duplicates: DuplicateGroup[] = outputs.triage.results
    .filter((r) => r.duplicates && r.duplicates.length > 0)
    .map((r) => ({ number: r.number, title: r.title, duplicates: r.duplicates }));

  const p0 = prioritised.filter((i) => i.priority === "P0").length;
  const p1 = prioritised.filter((i) => i.priority === "P1").length;

  const reviewQueueAvailable = outputs.reviewQueue !== null;
  const reviewQueue = [...(outputs.reviewQueue?.queue ?? [])].sort(
    (a, b) => b.score - a.score || a.number - b.number,
  );

  const goodFirstIssuesAvailable = outputs.firstIssues !== null;
  const goodFirstIssues = [...(outputs.firstIssues?.issues ?? [])].sort(
    (a, b) => b.score - a.score || a.number - b.number,
  );

  const contributorsAvailable = outputs.contributors !== null;
  const contributors = [...(outputs.contributors?.contributors ?? [])]
    .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login))
    .slice(0, CONTRIBUTOR_HIGHLIGHTS);

  return {
    repo,
    healthScore: outputs.health.score,
    counts: {
      openIssues: outputs.triage.results.length,
      p0,
      p1,
      staleIssues: stale.issues.length,
      stalePRs: stale.prs.length,
      duplicateGroups: duplicates.length,
      openPRs: reviewQueue.length,
    },
    prioritised,
    staleIssues: stale.issues,
    stalePRs: stale.prs,
    duplicates,
    reviewQueue,
    reviewQueueAvailable,
    goodFirstIssues,
    goodFirstIssuesAvailable,
    contributors,
    contributorsAvailable,
    contributorWindow: outputs.contributors?.window ?? null,
    releaseNotes: outputs.releaseNotes,
    health: outputs.health,
  };
}

/** Render the release-notes JSON as the markdown draft shown on the page. */
export function releaseNotesMarkdown(notes: ReleaseNotesOutput): string {
  const lines: string[] = [`# Release ${notes.version}`, ""];
  const section = (title: string, items: string[]): void => {
    if (items.length === 0) return;
    lines.push(`## ${title}`, "");
    for (const item of items) lines.push(item);
    lines.push("");
  };
  section("Features", notes.features);
  section("Fixes", notes.fixes);
  section("Docs", notes.docs);
  section("Breaking changes", notes.breaking);
  section("Other", notes.other);
  if (notes.contributors.length > 0) {
    lines.push(`## Contributors`, "", notes.contributors.map((c) => `@${c}`).join(", "), "");
  }
  if (notes.firstTimers.length > 0) {
    lines.push(`## First-time contributors`, "", notes.firstTimers.map((c) => `@${c}`).join(", "), "");
  }
  return lines.join("\n").trimEnd() + "\n";
}
