import test from "node:test";
import assert from "node:assert/strict";
import { buildPlan, releaseNotesMarkdown } from "./plan.js";
import type { KitOutputs } from "./kit.js";

function fixtureOutputs(): KitOutputs {
  return {
    triage: {
      repo: "demo/maintainer-kit",
      applied: false,
      results: [
        { number: 47, title: "Typo in README", labels: ["documentation"], priority: "P3", reason: "Docs.", changes: [], duplicates: [], closedAsDuplicate: null },
        { number: 45, title: "Crash on startup", labels: ["bug"], priority: "P0", reason: "Crash.", changes: [], duplicates: [{ number: 44, title: "Crash on startup (again)", score: 0.9 }], closedAsDuplicate: null },
        { number: 48, title: "Slow triage", labels: ["performance"], priority: "P1", reason: "Slow.", changes: [], duplicates: [], closedAsDuplicate: null },
      ],
    },
    stale: {
      issues: [{ number: 48, title: "Slow triage", daysStale: 77 }],
      prs: [{ number: 42, title: "Add labels sync", daysStale: 40 }],
      daysIssue: 60,
      daysPR: 30,
    },
    releaseNotes: {
      version: "v0.4.0",
      features: ["- Add labels sync command (#42) by @alice"],
      fixes: [],
      docs: [],
      other: [],
      breaking: [],
      contributors: ["alice"],
      firstTimers: ["carol"],
    },
    health: {
      score: 85,
      areas: {},
      topContributorShare: 0.5,
      busFactorRisk: false,
      inputs: {},
    },
    reviewQueue: {
      repo: "demo/maintainer-kit",
      limit: 10,
      queue: [
        {
          number: 50, title: "Add demo fixtures for offline runs", author: "carol",
          createdAt: "2026-11-30T09:00:00Z", updatedAt: "2026-11-30T09:00:00Z",
          additions: 320, deletions: 0, changedFiles: 2, reviews: [],
          checks: { state: "unknown", total: 0 }, score: 23, reasons: ["no reviews yet (+15)"],
        },
        {
          number: 51, title: "Refactor audit output", author: "bob",
          createdAt: "2026-11-10T14:30:00Z", updatedAt: "2026-11-10T14:30:00Z",
          additions: 64, deletions: 48, changedFiles: 3, reviews: [],
          checks: { state: "unknown", total: 0 }, score: 51, reasons: ["no reviews yet (+15)"],
        },
      ],
    },
    firstIssues: {
      repo: "demo/maintainer-kit",
      limit: 10,
      issues: [
        { number: 46, title: "How do I run the demo offline?", score: 65, reasons: ["no comments yet (+5)"] },
        { number: 47, title: "Typo in README quick start", score: 85, reasons: ["label 'good-first-issue' (+25)"] },
      ],
    },
    contributors: {
      repo: "demo/maintainer-kit",
      since: null,
      window: "all time (latest 300 commits)",
      contributors: [
        { login: "bob", commits: 3, firstSeen: "2026-11-19T09:45:00Z", lastSeen: "2026-11-27T10:15:00Z" },
        { login: "alice", commits: 6, firstSeen: "2026-11-18T14:10:00Z", lastSeen: "2026-11-28T15:00:00Z" },
        { login: "carol", commits: 2, firstSeen: "2026-11-26T09:05:00Z", lastSeen: "2026-11-28T09:00:00Z" },
      ],
    },
  };
}

test("orders the plan P0 first, then P1, then P3", () => {
  const plan = buildPlan("demo/maintainer-kit", fixtureOutputs());
  assert.deepEqual(plan.prioritised.map((i) => i.number), [45, 48, 47]);
  assert.equal(plan.counts.p0, 1);
  assert.equal(plan.counts.p1, 1);
  assert.equal(plan.counts.openIssues, 3);
});

test("collects stale items and duplicate groups", () => {
  const plan = buildPlan("demo/maintainer-kit", fixtureOutputs());
  assert.equal(plan.counts.staleIssues, 1);
  assert.equal(plan.counts.stalePRs, 1);
  assert.equal(plan.counts.duplicateGroups, 1);
  assert.deepEqual(plan.duplicates, [{ number: 45, title: "Crash on startup", duplicates: [{ number: 44, title: "Crash on startup (again)", score: 0.9 }] }]);
});

test("release notes draft groups sections and names contributors", () => {
  const md = releaseNotesMarkdown(fixtureOutputs().releaseNotes);
  assert.match(md, /# Release v0\.4\.0/);
  assert.match(md, /## Features/);
  assert.match(md, /Add labels sync command/);
  assert.match(md, /@alice/);
  assert.match(md, /First-time contributors/);
  assert.match(md, /@carol/);
});

test("empty repo produces an empty plan", () => {
  const empty = fixtureOutputs();
  empty.triage.results = [];
  empty.stale.issues = [];
  empty.stale.prs = [];
  const plan = buildPlan("mq050831/maintainer-kit", empty);
  assert.equal(plan.counts.openIssues, 0);
  assert.deepEqual(plan.prioritised, []);
  assert.deepEqual(plan.duplicates, []);
});

test("orders the review queue by score, highest first", () => {
  const plan = buildPlan("demo/maintainer-kit", fixtureOutputs());
  assert.deepEqual(plan.reviewQueue.map((p) => p.number), [51, 50]);
  assert.equal(plan.counts.openPRs, 2);
  assert.equal(plan.reviewQueueAvailable, true);
});

test("orders good first issues by score and contributors by commits", () => {
  const plan = buildPlan("demo/maintainer-kit", fixtureOutputs());
  assert.deepEqual(plan.goodFirstIssues.map((i) => i.number), [47, 46]);
  assert.equal(plan.goodFirstIssuesAvailable, true);
  assert.deepEqual(plan.contributors.map((c) => c.login), ["alice", "bob", "carol"]);
  assert.equal(plan.contributorsAvailable, true);
  assert.equal(plan.contributorWindow, "all time (latest 300 commits)");
});

test("failed first-issue and contributors runs are labelled unavailable, not empty", () => {
  const outputs = fixtureOutputs();
  outputs.firstIssues = null;
  outputs.contributors = null;
  const plan = buildPlan("demo/maintainer-kit", outputs);
  assert.equal(plan.goodFirstIssuesAvailable, false);
  assert.deepEqual(plan.goodFirstIssues, []);
  assert.equal(plan.contributorsAvailable, false);
  assert.deepEqual(plan.contributors, []);
  assert.equal(plan.contributorWindow, null);
});

test("a failed review-queue run is labelled unavailable, not empty", () => {
  const outputs = fixtureOutputs();
  outputs.reviewQueue = null;
  const plan = buildPlan("demo/maintainer-kit", outputs);
  assert.equal(plan.reviewQueueAvailable, false);
  assert.deepEqual(plan.reviewQueue, []);
  assert.equal(plan.counts.openPRs, 0);
});
