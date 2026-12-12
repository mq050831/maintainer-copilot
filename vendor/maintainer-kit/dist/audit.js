// Dependency audit: parse `npm audit --json` and `npm outdated --json`
// into a short summary a maintainer can act on, with CVE-level detail
// (advisory title, URL, affected range, fix available), fix suggestions,
// and a local license summary from node_modules. Pure parsing + a thin
// runner over child_process so the parsing is testable offline.
// Note: `npm audit` and `npm outdated` DO query the npm registry over the
// network; only the license scan is fully local. When the registry is
// unreachable, npm produces no JSON — that is reported as a warning, not
// silently as "0 vulnerabilities" (see auditDirectory).
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { formatCount } from './format.js';
const run = promisify(execFile);
const NON_PERMISSIVE = /^(GPL|AGPL|LGPL|SSPL|CC-BY-NC|BUSL|OSL|EPL)/i;
function fixSuggestionFor(fix) {
    const bump = `update ${fix.name} to >=${fix.version}`;
    return fix.isSemVerMajor
        ? `${bump} (major version bump. Check for breaking changes first)`
        : bump;
}
function detailFrom(name, v) {
    // `via` is an array of advisory objects, or (for transitive
    // vulnerabilities) plain package-name strings.
    const via = v.via ?? [];
    const advisory = via.find((x) => typeof x === 'object');
    const viaNames = via.filter((x) => typeof x === 'string');
    const title = advisory?.title ?? v.title ?? (viaNames.length > 0
        ? `Transitive vulnerability via ${viaNames.join(', ')}`
        : 'Vulnerability');
    // Only trust a fixAvailable object that actually names a version;
    // a malformed one would otherwise render "update x to >=undefined".
    const rawFix = v.fixAvailable;
    const fixAvailable = (rawFix && typeof rawFix === 'object'
        && typeof rawFix.name === 'string' && typeof rawFix.version === 'string')
        ? { name: rawFix.name, version: rawFix.version, isSemVerMajor: rawFix.isSemVerMajor === true }
        : false;
    const detail = {
        name,
        severity: v.severity ?? advisory?.severity ?? 'low',
        title,
        url: advisory?.url ?? '',
        range: advisory?.range ?? v.range ?? '',
        fixAvailable,
    };
    if (typeof detail.fixAvailable === 'object') {
        detail.fixSuggestion = fixSuggestionFor(detail.fixAvailable);
    }
    return detail;
}
export function parseAudit(json) {
    const root = (json ?? {});
    const summary = { total: 0, critical: 0, high: 0, moderate: 0, low: 0, info: 0, top: [], details: [] };
    const severityRank = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };
    const list = [];
    for (const [name, v] of Object.entries(root.vulnerabilities ?? {})) {
        list.push(detailFrom(name, v));
    }
    for (const adv of Object.values(root.advisories ?? {})) {
        list.push({
            name: adv.module_name ?? 'unknown',
            severity: adv.severity ?? 'low',
            title: adv.title ?? '',
            url: adv.url ?? '',
            range: adv.vulnerable_versions ?? '',
            fixAvailable: false,
            ...(adv.patched_versions ? { fixSuggestion: `update ${adv.module_name ?? 'unknown'} to ${adv.patched_versions}` } : {}),
        });
    }
    summary.total = list.length;
    for (const v of list) {
        if (v.severity === 'critical')
            summary.critical += 1;
        else if (v.severity === 'high')
            summary.high += 1;
        else if (v.severity === 'moderate')
            summary.moderate += 1;
        else if (v.severity === 'info')
            summary.info += 1;
        // Unknown severities fall through to low (previous behaviour).
        else
            summary.low += 1;
    }
    list.sort((a, b) => (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9));
    summary.details = list;
    summary.top = list.slice(0, 10).map(({ name, severity, title }) => ({ name, severity, title }));
    return summary;
}
export function parseOutdated(json) {
    const root = (json ?? {});
    const summary = { count: 0, major: [], minor: [] };
    for (const [name, v] of Object.entries(root)) {
        // Missing fields must not throw (v.current.split on undefined) and
        // must not leak `undefined` into the JSON output. An entry with no
        // current or latest version is unclassifiable, not outdated: the
        // old code coerced the missing field to '' and the major-number
        // comparison then filed it as a major or minor update.
        const current = typeof v?.current === 'string' ? v.current : '';
        const wanted = typeof v?.wanted === 'string' ? v.wanted : '';
        const latest = typeof v?.latest === 'string' ? v.latest : '';
        if (!current || !latest)
            continue;
        summary.count += 1;
        const cur = current.split('.')[0];
        const lat = latest.split('.')[0];
        const item = { name, current, wanted, latest };
        if (cur !== lat)
            summary.major.push(item);
        else
            summary.minor.push(item);
    }
    return summary;
}
function licenseOf(pkg) {
    const p = (pkg ?? {});
    const lic = p.license;
    if (typeof lic === 'string')
        return lic;
    if (Array.isArray(lic))
        return lic.map((l) => l.type ?? '').filter(Boolean).join(' / ') || null;
    if (lic && typeof lic === 'object')
        return lic.type ?? null;
    if (Array.isArray(p.licenses)) {
        return p.licenses.map((l) => (typeof l === 'string' ? l : (l?.type ?? ''))).filter(Boolean).join(' / ') || null;
    }
    return null;
}
/**
 * True when any alternative in a license expression is non-permissive.
 * A bare prefix test misses dual licensing ("MIT OR GPL-3.0" starts
 * with MIT), so split SPDX OR/AND expressions (and the " / " join used
 * for license arrays) and test each alternative.
 */
function isNonPermissive(lic) {
    return lic.split(/\s+(?:OR|AND)\s+|\s*\/\s*/).some((part) => {
        // Parenthesised expressions ("(GPL-3.0 OR MIT)", "(GPL-3.0)") leave
        // a leading '(' on the first alternative, which the anchored
        // NON_PERMISSIVE test would never match — strip parens first.
        const clean = part.trim().replace(/^[()]+|[()]+$/g, '');
        return NON_PERMISSIVE.test(clean);
    });
}
/** Read every node_modules package's `license` field (no network) and
 *  summarize counts by license, flagging non-permissive ones. */
export function scanLicenses(dir) {
    const summary = { available: false, total: 0, counts: {}, nonPermissive: [] };
    const modulesDir = join(dir, 'node_modules');
    if (!existsSync(modulesDir))
        return summary;
    summary.available = true;
    let entries;
    try {
        entries = readdirSync(modulesDir, { withFileTypes: true });
    }
    catch {
        return summary;
    }
    const readPkg = (name) => {
        try {
            const pkg = JSON.parse(readFileSync(join(modulesDir, name, 'package.json'), 'utf8'));
            const lic = licenseOf(pkg) ?? 'UNKNOWN';
            summary.counts[lic] = (summary.counts[lic] ?? 0) + 1;
            summary.total += 1;
            if (isNonPermissive(lic))
                summary.nonPermissive.push(name);
        }
        catch {
            // Unreadable package.json: skip it, don't fail the whole audit.
        }
    };
    for (const e of entries) {
        if (e.name.startsWith('.'))
            continue;
        // Symlinked package dirs (pnpm installs everything as symlinks)
        // count too; readPkg only needs the package.json path to resolve.
        if (!e.isDirectory() && !e.isSymbolicLink())
            continue;
        if (e.name.startsWith('@')) {
            // Scoped packages: node_modules/@scope/name
            try {
                for (const sub of readdirSync(join(modulesDir, e.name), { withFileTypes: true })) {
                    if (sub.isDirectory() || sub.isSymbolicLink())
                        readPkg(`${e.name}/${sub.name}`);
                }
            }
            catch {
                // Skip unreadable scope dirs.
            }
        }
        else {
            readPkg(e.name);
        }
    }
    return summary;
}
/** Run a command that prints JSON. Returns the parsed JSON plus whether
 *  the command actually produced one. npm exits non-zero when it finds
 *  vulnerabilities / outdated deps, with the JSON still on stdout — that
 *  counts as produced. When npm produces no JSON at all (registry
 *  unreachable, network error), or only an error object
 *  (`{"error": ...}`), `produced` is false so the caller can warn
 *  instead of silently reporting zero findings. */
async function runJson(cmd, args, cwd) {
    const parse = (text) => {
        try {
            const json = JSON.parse(text);
            // npm reports registry/network failures as {"error": {...}} on
            // stdout — that is a failure, not an empty audit.
            if (json !== null && typeof json === 'object' && 'error' in json) {
                return { json: null, produced: false };
            }
            return { json, produced: true };
        }
        catch {
            return { json: null, produced: false };
        }
    };
    try {
        const { stdout } = await run(cmd, args, { cwd, maxBuffer: 10 * 1024 * 1024 });
        if (!stdout.trim())
            return { json: null, produced: false };
        return parse(stdout);
    }
    catch (err) {
        const e = err;
        // npm itself missing is not "no vulnerabilities": fail loudly instead
        // of reporting a false clean audit.
        if (e.code === 'ENOENT') {
            throw new Error('audit: `npm` was not found on PATH. Install Node.js (https://nodejs.org) to run the dependency audit.');
        }
        if (e.stdout?.trim())
            return parse(e.stdout);
        return { json: null, produced: false };
    }
}
export async function auditDirectory(dir) {
    // Resolve and validate the directory first. Without this, a missing or
    // non-directory --dir made npm fail silently and the audit reported a
    // false "Clean: no vulnerabilities" (runJson returns null on failure).
    // `..` segments are normalized by resolve, so traversal stays inside
    // the path the user actually pointed at.
    const resolved = resolve(dir);
    let stat;
    try {
        stat = statSync(resolved);
    }
    catch {
        throw new Error(`audit: directory not found: ${dir} (resolved to ${resolved}). Pass an existing directory with --dir <path>, e.g. --dir .`);
    }
    if (!stat.isDirectory()) {
        throw new Error(`audit: not a directory: ${dir}. --dir must point to a directory, not a file.`);
    }
    if (!existsSync(join(resolved, 'package.json'))) {
        throw new Error(`audit: no package.json in ${resolved}. --dir must point to a Node project directory (npm audit needs a package.json).`);
    }
    const auditRun = await runJson('npm', ['audit', '--json'], resolved);
    const outdatedRun = await runJson('npm', ['outdated', '--json'], resolved);
    const warnings = [];
    if (!auditRun.produced) {
        warnings.push('npm audit produced no result (registry unreachable?). Vulnerability counts are incomplete, not necessarily zero.');
    }
    if (!outdatedRun.produced) {
        warnings.push('npm outdated produced no result (registry unreachable?). Outdated counts are incomplete.');
    }
    return { audit: parseAudit(auditRun.json), outdated: parseOutdated(outdatedRun.json), licenses: scanLicenses(resolved), warnings };
}
export function auditToMarkdown(dir, audit, outdated, licenses, warnings = []) {
    // The info bucket is only shown when non-zero, so existing output for
    // audits without info-severity advisories is byte-identical.
    const vulnLine = `- Vulnerabilities: ${formatCount(audit.total)} total (critical ${formatCount(audit.critical)}, high ${formatCount(audit.high)}, moderate ${formatCount(audit.moderate)}, low ${formatCount(audit.low)}${audit.info > 0 ? `, info ${formatCount(audit.info)}` : ''})`;
    const lines = [
        `# Dependency audit: ${dir}`,
        ``,
        vulnLine,
        `- Outdated packages: ${formatCount(outdated.count)} (${formatCount(outdated.major.length)} major, ${formatCount(outdated.minor.length)} minor)`,
        ``,
    ];
    if (warnings.length > 0) {
        for (const w of warnings)
            lines.push(`> ${w}`, ``);
    }
    if (audit.details.length > 0) {
        lines.push(`### Vulnerabilities`);
        for (const v of audit.details) {
            lines.push(`- [${v.severity}] **${v.name}**: ${v.title}`);
            if (v.url)
                lines.push(`  - Advisory: ${v.url}`);
            if (v.range)
                lines.push(`  - Affected: ${v.range}`);
            if (v.fixSuggestion)
                lines.push(`  - Fix: ${v.fixSuggestion}`);
            else if (v.fixAvailable === false)
                lines.push(`  - Fix: no fix available. Review the advisory.`);
        }
        lines.push(``);
    }
    if (outdated.major.length > 0) {
        lines.push(`### Major updates available`);
        for (const d of outdated.major)
            lines.push(`- **${d.name}**: ${d.current} to ${d.latest} (wanted ${d.wanted})`);
        lines.push(``);
    }
    // Minor updates were counted in the summary but never named, while
    // the --json output lists them: show them here too so the human
    // output and the JSON agree on what is outdated.
    if (outdated.minor.length > 0) {
        lines.push(`### Minor updates available`);
        for (const d of outdated.minor)
            lines.push(`- **${d.name}**: ${d.current} to ${d.latest} (wanted ${d.wanted})`);
        lines.push(``);
    }
    if (licenses) {
        if (!licenses.available) {
            lines.push(`### Licenses`, ``, `_Licenses unavailable (run npm install)._`, ``);
        }
        else {
            lines.push(`### Licenses (${formatCount(licenses.total)} packages)`);
            for (const [lic, count] of Object.entries(licenses.counts).sort((a, b) => b[1] - a[1])) {
                lines.push(`- ${lic}: ${formatCount(count)}`);
            }
            if (licenses.nonPermissive.length > 0) {
                lines.push(``, `Non-permissive licenses detected: ${licenses.nonPermissive.map((n) => `**${n}**`).join(', ')}. Check compatibility before distributing.`);
            }
            lines.push(``);
        }
    }
    // "Clean" only when the data is complete: with a registry warning the
    // counts are incomplete (not zero), so claiming a clean audit would
    // contradict the warning printed just above.
    if (audit.total === 0 && outdated.count === 0 && warnings.length === 0)
        lines.push(`_Clean: no vulnerabilities and no outdated packages._`, ``);
    lines.push(`> Generated by maintainer-kit.`);
    return lines.join('\n');
}
