/**
 * Summary for a triage plan.
 *
 * summarize() is rule-based and runs fully offline: it turns the plan's
 * counts into plain-language lines. It is the fallback and the default.
 *
 * LLM hook: to plug in a real model later, implement LlmProvider and pass
 * it to summarizeWithProvider(). The provider receives the plan as JSON
 * and returns the summary text. No provider is wired in yet and no API
 * key is read here; when a key becomes available during the event,
 * add the provider in one place (see the TODO in summarizeWithProvider)
 * and keep summarize() as the offline fallback.
 */

import type { TriagePlan } from "./plan.js";

export type LlmProvider = (planJson: string) => Promise<string>;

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

/**
 * TODO (event window): wire a real LLM provider here.
 *
 * Example shape once a key exists:
 *   const provider: LlmProvider = async (planJson) => {
 *     const res = await fetch("<provider endpoint>", {
 *       method: "POST",
 *       headers: { Authorization: `Bearer ${process.env.LLM_API_KEY}` },
 *       body: JSON.stringify({ model: "...", messages: [{ role: "user", content: planJson }] }),
 *     });
 *     ...
 *   };
 * Until then this function falls back to the rule-based summary and
 * never spends money or sends the plan anywhere.
 */
export async function summarizeWithProvider(plan: TriagePlan, provider?: LlmProvider): Promise<string> {
  if (!provider) return summarize(plan);
  try {
    return await provider(JSON.stringify(plan));
  } catch {
    return summarize(plan);
  }
}
