// Stage 4 deterministic grounding verification guardrail.
//
// AI generated findings are checked against facts the deterministic rule
// engine already knows: the files actually changed in the PR, the labels
// that exist in the repo, and the known owner handles. A finding that
// cites something outside those sets is treated as ungrounded and
// intercepted before it can reach the user. This module is pure and
// deterministic: no I/O, no randomness, no model calls.
/** Strip one leading @ so handles compare the same with or without it. */
function normalizeOwner(handle) {
    return handle.startsWith('@') ? handle.slice(1) : handle;
}
/** Copy a finding so callers' input objects are never mutated. */
function copyFinding(finding) {
    return {
        ...finding,
        ...(finding.labels ? { labels: [...finding.labels] } : {}),
        ...(finding.owners ? { owners: [...finding.owners] } : {}),
    };
}
/**
 * Verify AI findings against the deterministic facts in ctx.
 *
 * A finding is ungrounded when its cited file is not in validFiles and is
 * not 'PR-wide' or 'general', when validLabels is provided and any
 * proposed label is not in it, or when validOwners is provided and any
 * mentioned owner (compared without a leading @, case-insensitively) is
 * not in it. Every failed check is recorded in issues, not just the
 * first. Ungrounded findings go to filteredOut with grounded false.
 *
 * Severity clamp: when the rule engine rates the PR low risk, a
 * surviving high severity finding is clamped to medium and the clamp is
 * recorded in issues. Clamped findings stay in verified.
 *
 * Grounding score, formula (4):
 *   round(100 * count(file in validFiles or file is 'PR-wide')
 *         / max(1, total findings))
 * Note that 'general' passes the membership check above but does not
 * count toward the numerator under the literal formula, so a list of
 * only 'general' findings scores 0 even though none are filtered out.
 * One deliberate deviation: an empty findings list scores 100 instead of
 * the 0 the formula would give, because there is nothing to distrust.
 */
export function verifyFindings(findings, ctx) {
    const validFiles = new Set(ctx.validFiles);
    const validLabels = ctx.validLabels ? new Set(ctx.validLabels) : null;
    const validOwners = ctx.validOwners
        ? new Set(ctx.validOwners.map((owner) => normalizeOwner(owner).toLowerCase()))
        : null;
    const verified = [];
    const filteredOut = [];
    for (const finding of findings) {
        const issues = [];
        if (finding.file !== 'PR-wide' && finding.file !== 'general' && !validFiles.has(finding.file)) {
            issues.push(`unknown file: ${finding.file}`);
        }
        if (validLabels) {
            for (const label of finding.labels ?? []) {
                if (!validLabels.has(label)) {
                    issues.push(`unknown label: ${label}`);
                }
            }
        }
        if (validOwners) {
            for (const owner of finding.owners ?? []) {
                const handle = normalizeOwner(owner);
                if (!validOwners.has(handle.toLowerCase())) {
                    issues.push(`unknown owner: @${handle}`);
                }
            }
        }
        const copy = copyFinding(finding);
        if (issues.length > 0) {
            filteredOut.push({ ...copy, grounded: false, issues });
            continue;
        }
        if (ctx.ruleRisk === 'low' && copy.severity === 'high') {
            copy.severity = 'medium';
            issues.push('severity clamped from high to medium (rule risk is low)');
        }
        verified.push({ ...copy, grounded: true, issues });
    }
    const groundedFiles = findings.filter((finding) => finding.file === 'PR-wide' || validFiles.has(finding.file)).length;
    const groundingScore = findings.length === 0
        ? 100
        : Math.round((100 * groundedFiles) / Math.max(1, findings.length));
    return { verified, filteredOut, groundingScore };
}
/** Short table-free markdown summary of a verification result. */
export function groundingToMarkdown(result) {
    const lines = [
        '### Grounding verification',
        `- Grounding score: ${result.groundingScore}/100`,
        `- Verified findings: ${result.verified.length}`,
        `- Filtered findings: ${result.filteredOut.length}`,
    ];
    for (const finding of result.filteredOut) {
        lines.push(`- Filtered: ${finding.file}: ${finding.issues.join('; ')}`);
    }
    return lines.join('\n');
}
