/**
 * Regenerate the bundled preloaded example snapshots in snapshots/.
 *
 * Runs the real live analysis (vendored maintainer-kit against the
 * GitHub API) for each repo below and stores the exact /api/analyze
 * payload with its generation timestamp. Set GITHUB_TOKEN to avoid
 * the unauthenticated 60 requests/hour quota; the token is only read
 * from the environment by maintainer-kit and is never written out.
 *
 * Usage: npm run build && node scripts/generate-snapshots.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runAnalysis } from "../dist/kit.js";
import { buildPlan, releaseNotesMarkdown } from "../dist/plan.js";
import { summarizeWithProvider } from "../dist/summarize.js";

const REPOS = ["facebook/react", "mq050831/maintainer-kit", "mq050831/maintainer-copilot"];
const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "snapshots");
await mkdir(outDir, { recursive: true });

// Snapshots always carry the rule-based summary, labelled as such.
delete process.env.NEBIUS_API_KEY;

for (const repo of REPOS) {
  const outputs = await runAnalysis(repo, { demo: false });
  const plan = buildPlan(repo, outputs);
  const summary = await summarizeWithProvider(plan, null);
  const generatedAt = new Date().toISOString();
  const snapshot = {
    repo,
    generatedAt,
    source: "live",
    payload: {
      repo,
      demo: false,
      cached: false,
      stale: false,
      snapshot: false,
      cachedAt: null,
      notice: null,
      plan,
      releaseNotesDraft: releaseNotesMarkdown(outputs.releaseNotes),
      summary: summary.text,
      summarySource: summary.source,
      summaryModel: summary.model,
      summaryLatencyMs: summary.latencyMs,
      generatedAt,
    },
  };
  const file = resolve(outDir, `${repo.replace("/", "--")}.json`);
  await writeFile(file, JSON.stringify(snapshot));
  console.log(
    `${repo}: health ${plan.healthScore}, ${plan.counts.openIssues} open issues, ` +
      `reviewQueueAvailable=${plan.reviewQueueAvailable}, wrote ${file}`,
  );
}
