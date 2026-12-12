import test from "node:test";
import assert from "node:assert/strict";
import { summarize, summarizeWithProvider } from "./summarize.js";
import { buildPlan } from "./plan.js";
import type { KitOutputs } from "./kit.js";

function emptyOutputs(): KitOutputs {
  return {
    triage: { repo: "mq050831/maintainer-kit", applied: false, results: [] },
    stale: { issues: [], prs: [], daysIssue: 60, daysPR: 30 },
    releaseNotes: { version: "Unreleased", features: [], fixes: [], docs: [], other: [], breaking: [], contributors: [], firstTimers: [] },
    health: { score: 46, areas: {}, topContributorShare: 1, busFactorRisk: true, inputs: {} },
  };
}

test("summarizes an empty repo honestly", () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const text = summarize(plan);
  assert.match(text, /Health score 46\/100/);
  assert.match(text, /No open issues to triage/);
  assert.match(text, /Nothing stale/);
});

test("summarizes a busy repo with the top priority first", () => {
  const outputs = emptyOutputs();
  outputs.triage.results = [
    { number: 45, title: "Crash on startup", labels: ["bug"], priority: "P0", reason: "Crash.", changes: [], duplicates: [], closedAsDuplicate: null },
    { number: 46, title: "How do I run the demo?", labels: ["question"], priority: "P3", reason: "Question.", changes: [], duplicates: [], closedAsDuplicate: null },
  ];
  outputs.stale.issues = [{ number: 45, title: "Crash on startup", daysStale: 90 }];
  const plan = buildPlan("demo/maintainer-kit", outputs);
  const text = summarize(plan);
  assert.match(text, /2 open issues triaged: 1 P0, 0 P1/);
  assert.match(text, /Do first: #45 Crash on startup \(P0\)/);
  assert.match(text, /1 stale issues/);
});

test("falls back to the rule-based summary when no provider is wired in", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  assert.equal(await summarizeWithProvider(plan), summarize(plan));
});

test("falls back to the rule-based summary when the provider fails", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const failing = async (): Promise<string> => {
    throw new Error("provider down");
  };
  assert.equal(await summarizeWithProvider(plan, failing), summarize(plan));
});
