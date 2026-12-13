import test from "node:test";
import assert from "node:assert/strict";
import { clearCache, createApp } from "./server.js";

// The demo assertions below expect the rule-based summary label, so make
// sure no real Nebius key leaks in from the environment running tests.
delete process.env.NEBIUS_API_KEY;

function listen(): Promise<{ base: string; close: () => Promise<void> }> {
  return new Promise((resolvePromise) => {
    const app = createApp();
    app.listen(0, "127.0.0.1", () => {
      const address = app.address();
      if (!address || typeof address === "string") throw new Error("server did not bind");
      resolvePromise({
        base: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => app.close(() => done())),
      });
    });
  });
}

test("GET / serves the app page", async () => {
  const { base, close } = await listen();
  try {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Maintainer Copilot/);
    assert.match(html, /repo-url/);
    assert.doesNotMatch(html, /<svg/i);
  } finally {
    await close();
  }
});

test("POST /api/analyze in demo mode returns a real CLI-derived plan labelled demo", async () => {
  const { base, close } = await listen();
  try {
    const res = await fetch(`${base}/api/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repoUrl: "https://github.com/mq050831/maintainer-kit", demo: true }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      repo: string;
      demo: boolean;
      summary: string;
      summarySource: string;
      summaryModel: string | null;
      summaryLatencyMs: number | null;
      plan: {
        counts: { openIssues: number; p0: number; staleIssues: number; stalePRs: number; openPRs: number };
        prioritised: { number: number }[];
        reviewQueue: { number: number; score: number }[];
        reviewQueueAvailable: boolean;
        goodFirstIssues: { number: number; score: number }[];
        goodFirstIssuesAvailable: boolean;
        contributors: { login: string; commits: number }[];
        contributorsAvailable: boolean;
        contributorWindow: string | null;
        duplicates: { number: number; title: string; duplicates: { number: number; title: string; score: number }[] }[];
      };
      releaseNotesDraft: string;
    };
    assert.equal(data.demo, true);
    assert.equal(data.repo, "mq050831/maintainer-kit");
    // Demo fixtures: 6 triaged issues, 3 of them P0; 1 stale issue, no stale PRs
    // under this project's .maintainerkit.json (60/30 day thresholds).
    assert.equal(data.plan.counts.openIssues, 6);
    assert.equal(data.plan.counts.p0, 3);
    assert.equal(data.plan.counts.staleIssues, 1);
    assert.equal(data.plan.counts.stalePRs, 0);
    assert.equal(data.plan.prioritised[0].number, 45);
    // Demo review queue: PR #51 (score 51) ahead of PR #50 (score 23).
    assert.equal(data.plan.reviewQueueAvailable, true);
    assert.equal(data.plan.counts.openPRs, 2);
    assert.deepEqual(data.plan.reviewQueue.map((p) => p.number), [51, 50]);
    // Demo good first issues: #47 (score 85) first; contributors alice on top.
    assert.equal(data.plan.goodFirstIssuesAvailable, true);
    assert.equal(data.plan.goodFirstIssues[0].number, 47);
    assert.equal(data.plan.goodFirstIssues[0].score, 85);
    assert.equal(data.plan.contributorsAvailable, true);
    assert.deepEqual(data.plan.contributors.map((c) => c.login), ["alice", "bob", "carol", "dave"]);
    assert.match(data.plan.contributorWindow ?? "", /latest 300 commits/);
    // Duplicate refs are objects with number/title/score, not bare numbers:
    // the page once rendered them as "#[object Object]" (tester feedback).
    assert.ok(data.plan.duplicates.length > 0);
    for (const group of data.plan.duplicates) {
      assert.equal(typeof group.number, "number");
      for (const ref of group.duplicates) {
        assert.equal(typeof ref.number, "number");
        assert.equal(typeof ref.title, "string");
        assert.equal(typeof ref.score, "number");
      }
    }
    assert.doesNotMatch(JSON.stringify(data.plan.duplicates), /\[object Object\]/);
    assert.match(data.summary, /Health score 88\/100/);
    assert.match(data.summary, /review #51/);
    // No NEBIUS_API_KEY in the test environment: rule-based, labelled so.
    assert.equal(data.summarySource, "rule-based");
    assert.equal(data.summaryModel, null);
    assert.equal(data.summaryLatencyMs, null);
    assert.match(data.releaseNotesDraft, /# Release v0\.4\.0/);
  } finally {
    await close();
  }
});

test("POST /api/analyze serves a repeat request from the 15 minute cache", async () => {
  clearCache();
  const { base, close } = await listen();
  try {
    const body = JSON.stringify({ repoUrl: "mq050831/maintainer-kit", demo: true });
    const first = await fetch(`${base}/api/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const firstData = (await first.json()) as { cached: boolean; generatedAt: string };
    assert.equal(firstData.cached, false);
    const second = await fetch(`${base}/api/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const secondData = (await second.json()) as { cached: boolean; generatedAt: string };
    assert.equal(secondData.cached, true);
    assert.equal(secondData.generatedAt, firstData.generatedAt);
  } finally {
    await close();
  }
});

test("POST /api/analyze rejects an unparseable repo", async () => {
  const { base, close } = await listen();
  try {
    const res = await fetch(`${base}/api/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repoUrl: "not a repo" }),
    });
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error: string };
    assert.match(data.error, /Could not parse/);
  } finally {
    await close();
  }
});
