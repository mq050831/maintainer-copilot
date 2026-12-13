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
    reviewQueue: { repo: "mq050831/maintainer-kit", limit: 10, queue: [] },
    firstIssues: null,
    contributors: null,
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
  const result = await summarizeWithProvider(plan);
  assert.equal(result.text, summarize(plan));
  assert.equal(result.source, "rule-based");
  assert.equal(result.model, null);
});

test("falls back to the rule-based summary when the provider fails", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const failing = {
    source: "nebius" as const,
    model: "test-model",
    run: async (): Promise<string> => {
      throw new Error("provider down");
    },
  };
  const result = await summarizeWithProvider(plan, failing);
  assert.equal(result.text, summarize(plan));
  assert.equal(result.source, "rule-based");
  assert.equal(result.model, null);
});

test("falls back when the provider returns only whitespace", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const empty = {
    source: "nebius" as const,
    model: "test-model",
    run: async (): Promise<string> => "   ",
  };
  const result = await summarizeWithProvider(plan, empty);
  assert.equal(result.text, summarize(plan));
  assert.equal(result.source, "rule-based");
});

test("labels a provider summary with its source and model", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const provider = {
    source: "nebius" as const,
    model: "test-model",
    run: async (): Promise<string> => "  Model-written summary.  ",
  };
  const result = await summarizeWithProvider(plan, provider);
  assert.equal(result.text, "Model-written summary.");
  assert.equal(result.source, "nebius");
  assert.equal(result.model, "test-model");
});

test("measures provider call latency in milliseconds", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const provider = {
    source: "nebius" as const,
    model: "test-model",
    run: async (): Promise<string> => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return "Model-written summary.";
    },
  };
  const result = await summarizeWithProvider(plan, provider);
  assert.equal(result.source, "nebius");
  assert.equal(typeof result.latencyMs, "number");
  assert.ok(result.latencyMs !== null && result.latencyMs >= 25);
});

test("latency is null without a provider and measured on failure", async () => {
  const plan = buildPlan("mq050831/maintainer-kit", emptyOutputs());
  const noProvider = await summarizeWithProvider(plan);
  assert.equal(noProvider.latencyMs, null);
  const failing = {
    source: "nebius" as const,
    model: "test-model",
    run: async (): Promise<string> => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      throw new Error("provider down");
    },
  };
  const failed = await summarizeWithProvider(plan, failing);
  assert.equal(failed.source, "rule-based");
  assert.equal(typeof failed.latencyMs, "number");
  assert.ok(failed.latencyMs !== null && failed.latencyMs >= 15);
});

test("rule-based summary names the top PR to review", () => {
  const outputs = emptyOutputs();
  outputs.reviewQueue = {
    repo: "demo/maintainer-kit",
    limit: 10,
    queue: [
      {
        number: 51, title: "Refactor audit output", author: "bob",
        createdAt: "2026-11-10T14:30:00Z", updatedAt: "2026-11-10T14:30:00Z",
        additions: 64, deletions: 48, changedFiles: 3, reviews: [],
        checks: { state: "unknown", total: 0 }, score: 51, reasons: ["no reviews yet (+15)"],
      },
    ],
  };
  const plan = buildPlan("demo/maintainer-kit", outputs);
  assert.match(summarize(plan), /1 PRs waiting for review; review #51 Refactor audit output first \(score 51\)/);
});
