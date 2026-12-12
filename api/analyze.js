/**
 * Vercel Function entry for POST /api/analyze.
 *
 * On Vercel the single-page app in public/ is served statically and
 * this function runs the exact same request handler as the local
 * server (src/server.ts, compiled to dist/ by `npm run build`).
 * vercel.json includeFiles ships vendor/** (the maintainer-kit CLI
 * spawned as a subprocess), dist/**, public/** and
 * .maintainerkit.json with the function, preserving the relative
 * paths the handler resolves from dist/server.js.
 *
 * maxDuration: a live analysis spawns four maintainer-kit runs
 * against the GitHub API, which can take well over the default
 * function duration. 60s is within the free Hobby limit.
 */
import { handleRequest } from "../dist/server.js";

export const config = {
  maxDuration: 60,
};

export default handleRequest;
