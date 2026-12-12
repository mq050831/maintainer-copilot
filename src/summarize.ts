/**
 * Summary for a triage plan.
 *
 * summarize() is rule-based and runs fully offline: it turns the plan's
 * counts into plain-language lines. It is the fallback and the default.
 *
 * summarizeWithProvider() runs a real model provider when one is wired
 * in (see src/nebius.ts, enabled by NEBIUS_API_KEY) and labels the
 * result with its source. Without a provider, or when the provider
 * fails, times out, or returns nothing usable, the rule-based summary
 * is returned and labelled rule-based. An AI summary is never
 * fabricated, and the label always matches what actually ran.
 */

import type { TriagePlan } from "./plan.js";

export interface SummaryProvider {
  source: "nebius";
  model: string;
  run: (plan: TriagePlan) => Promise<string>;
}

export interface SummaryResult {
  text: string;
  source: "nebius" | "rule-based";
  /** Model id when source is "nebius", otherwise null. */
  model: string | null;
}

export function summarize(plan: TriagePlan): string {
  const c = plan.counts;
  const lines: string[] = [];
  lines.push(`Health score ${plan.healthScore}/100 for ${plan.repo}.`);
  if (c.openIssues === 0) {
    lines.push("No open issues to triage. Nothing is waiting on a maintainer decision.");
  } else {
    lines.push(`${c.openIssues} open issues triaged: ${c.p0} P0, ${c.p1} P1.`);
    const top = plan.prioritised[0];
    if (top) lines.push(`Do first: #${top.number} ${top.title} (${top.priority}).`);
  }
  if (plan.reviewQueueAvailable && plan.reviewQueue.length > 0) {
    const topPr = plan.reviewQueue[0];
    lines.push(
      `${plan.reviewQueue.length} PRs waiting for review; review #${topPr.number} ${topPr.title} first (score ${topPr.score}).`,
    );
  }
  if (c.staleIssues + c.stalePRs > 0) {
    lines.push(`${c.staleIssues} stale issues and ${c.stalePRs} stale PRs need a close-or-revive decision.`);
  } else {
    lines.push("Nothing stale. No close-or-revive decisions pending.");
  }
  if (c.duplicateGroups > 0) {
    lines.push(`${c.duplicateGroups} issue groups look like duplicates and can be merged.`);
  }
  if (plan.releaseNotes.version && plan.releaseNotes.version !== "Unreleased") {
    lines.push(`Release notes draft ready for ${plan.releaseNotes.version}.`);
  }
  return lines.join(" ");
}

export async function summarizeWithProvider(
  plan: TriagePlan,
  provider?: SummaryProvider,
): Promise<SummaryResult> {
  if (provider) {
    try {
      const text = (await provider.run(plan)).trim();
      if (text !== "") {
        return { text, source: provider.source, model: provider.model };
      }
    } catch {
      // Fall through to the rule-based summary below.
    }
  }
  return { text: summarize(plan), source: "rule-based", model: null };
}
