// Release notes from merged PRs since a tag (or all recent merged PRs).
// Grouped by label so a maintainer can paste them into a GitHub release.
// Also tracks contributors, breaking changes, first-time contributors,
// a compare link, and can render a Keep-a-Changelog-style section.
function entry(pr) {
    // pr.user is null for deleted/ghost accounts; never throw on it.
    return `- ${pr.title} (#${pr.number}) by @${pr.user?.login ?? 'ghost'}`;
}
/**
 * Logins of commits authored on or before `sinceDate` (ISO date string).
 * Second source for the previous-contributor set: `mergedPulls` caps at
 * 5 pages / 500 PRs, so on big repos a contributor whose only PR is
 * beyond the cap would wrongly look like a first-timer — unless they
 * also have an old commit, which this catches. Callers union the result
 * with the logins from merged PRs and pass that set to `groupPulls`.
 * Commits with no GitHub login (null author) or an unparseable date are
 * skipped: they cannot be attributed to a PR author. Dates use the
 * committer instant (when the change landed), falling back to the
 * author date: a commit authored before the tag but merged (rebased or
 * cherry-picked) after it does not wrongly mark its author as a
 * previous contributor. The `<=` cutoff matches the PR side, where a
 * PR merged at exactly the tag instant is not counted as merged
 * after it.
 */
export function previousContributorsFromCommits(commits, sinceDate) {
    const out = new Set();
    const sinceMs = Date.parse(sinceDate);
    if (Number.isNaN(sinceMs))
        return out;
    for (const c of commits) {
        const login = c.author?.login;
        const date = c.commit?.committer?.date ?? c.commit?.author?.date;
        if (!login || !date)
            continue;
        const ms = Date.parse(date);
        if (Number.isNaN(ms))
            continue;
        if (ms <= sinceMs)
            out.add(login);
    }
    return out;
}
/** True when a PR is a breaking change: `breaking-change` label, a
 *  conventional-commit `!` marker (feat!/fix!/chore!: …, including a
 *  scope: feat(api)!: …), or a "BREAKING CHANGE" note in the title
 *  or body. A bare mention that denies breaking ("No breaking
 *  changes", "this is not a breaking change", "non-breaking") is not
 *  one — unless the same text also carries an explicit
 *  "BREAKING CHANGE:" marker, which wins. */
export function isBreakingChange(pr) {
    const labels = pr.labels.map((l) => l.name.toLowerCase());
    if (labels.includes('breaking-change') || labels.includes('breaking change'))
        return true;
    if (/^[\w-]+(\([^)]*\))?!:/.test(pr.title.trim()))
        return true;
    const text = `${pr.title}\n${pr.body ?? ''}`;
    if (/BREAKING[ -]CHANGE:/i.test(text))
        return true;
    if (/\bno breaking changes?\b/i.test(text)
        || /\bnot a breaking change\b/i.test(text)
        || /non-breaking/i.test(text))
        return false;
    return /breaking change/i.test(text);
}
export function groupPulls(version, pulls, previousContributors, opts) {
    const notes = {
        version,
        features: [],
        fixes: [],
        docs: [],
        other: [],
        breaking: [],
        contributors: [],
        firstTimers: [],
    };
    const seenAuthors = new Set();
    for (const pr of pulls) {
        const labels = pr.labels.map((l) => l.name.toLowerCase());
        if (labels.includes('enhancement') || labels.includes('feature'))
            notes.features.push(entry(pr));
        else if (labels.includes('bug') || labels.includes('fix'))
            notes.fixes.push(entry(pr));
        else if (labels.includes('documentation') || labels.includes('docs'))
            notes.docs.push(entry(pr));
        else
            notes.other.push(entry(pr));
        if (isBreakingChange(pr))
            notes.breaking.push(entry(pr));
        const login = pr.user?.login ?? 'ghost';
        if (!seenAuthors.has(login)) {
            seenAuthors.add(login);
            notes.contributors.push(login);
            if (previousContributors && !previousContributors.has(login))
                notes.firstTimers.push(login);
        }
    }
    // A compare link only makes sense for a real release version, not for
    // the "Unreleased" / "Since <tag>" placeholders the CLI uses by default.
    if (opts?.since && opts?.repoSlug && version !== 'Unreleased' && !version.startsWith('Since ')) {
        notes.compareUrl = `https://github.com/${opts.repoSlug}/compare/${opts.since}...${version}`;
    }
    return notes;
}
export function notesToMarkdown(notes) {
    const lines = [`## ${notes.version}`, ``];
    if (notes.compareUrl)
        lines.push(`[Full changelog](${notes.compareUrl})`, ``);
    const section = (title, items) => {
        if (items.length === 0)
            return;
        lines.push(`### ${title}`, ...items, ``);
    };
    section('Breaking changes', notes.breaking);
    section('Features', notes.features);
    section('Bug fixes', notes.fixes);
    section('Documentation', notes.docs);
    section('Other changes', notes.other);
    if (notes.contributors.length > 0) {
        const names = notes.contributors.map((c) => {
            const first = notes.firstTimers.includes(c) ? ' (first contribution)' : '';
            return `@${c}${first}`;
        });
        lines.push(`### Contributors`, names.join(', '), ``);
    }
    if (notes.breaking.length === 0 &&
        notes.features.length === 0 &&
        notes.fixes.length === 0 &&
        notes.docs.length === 0 &&
        notes.other.length === 0) {
        lines.push('_No merged pull requests in this range._', ``);
    }
    return lines.join('\n');
}
function today() {
    return new Date().toISOString().slice(0, 10);
}
/** Render the notes as a Keep-a-Changelog-style CHANGELOG.md section:
 *  `## [version] - YYYY-MM-DD` with breaking changes first, then
 *  Added / Fixed / Changed subsections. */
export function notesToChangelog(notes, date = today()) {
    const lines = [`## [${notes.version}] - ${date}`, ``];
    if (notes.compareUrl)
        lines.push(`[Full changelog](${notes.compareUrl})`, ``);
    const section = (title, items) => {
        if (items.length === 0)
            return;
        lines.push(`### ${title}`, ...items, ``);
    };
    section('Breaking changes', notes.breaking);
    section('Added', notes.features);
    section('Fixed', notes.fixes);
    section('Changed', [...notes.docs, ...notes.other]);
    if (notes.contributors.length > 0) {
        lines.push(`### Contributors`, ``);
        for (const c of notes.contributors) {
            const first = notes.firstTimers.includes(c) ? ' (first contribution)' : '';
            lines.push(`- @${c}${first}`);
        }
        lines.push(``);
    }
    if (notes.breaking.length === 0 &&
        notes.features.length === 0 &&
        notes.fixes.length === 0 &&
        notes.docs.length === 0 &&
        notes.other.length === 0) {
        lines.push('_No merged pull requests in this range._', ``);
    }
    return lines.join('\n');
}
