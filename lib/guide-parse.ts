// R53: pure helpers for the guide's headings. A heading may end with an explicit anchor, `## 标题 {#data-storage}`, and
// a level-2 heading may carry a kicker before a bar, `## 操作顺序 | 一个月怎么用 {#monthly-flow}`. Headings without an
// anchor get one from their position (s-<n>), so every heading can be linked.

export type GuideHeading = { level: 2 | 3 | 4; id: string; title: string; kicker: string | null };

const ANCHOR = /\s*\{#([a-z0-9][a-z0-9-]*)\}\s*$/;

/** "Title {#id}" → { text: "Title", id: "id" }; no anchor → id null. */
export function splitAnchor(text: string): { text: string; id: string | null } {
    const m = text.match(ANCHOR);
    return m ? { text: text.slice(0, m.index).trim(), id: m[1] } : { text: text.trim(), id: null };
}

/** "Kicker | Title" → both; no bar → kicker null. */
export function splitKicker(text: string): { kicker: string | null; title: string } {
    const i = text.indexOf(' | ');
    return i > 0 ? { kicker: text.slice(0, i).trim(), title: text.slice(i + 3).trim() } : { kicker: null, title: text };
}

/** Level 2 to 4 headings in order, outside fenced code. Fallback ids count every heading from 1. */
export function headingsOf(markdown: string): GuideHeading[] {
    const out: GuideHeading[] = [];
    let fence = false;
    let n = 0;
    for (const line of markdown.split('\n')) {
        if (/^\s*```/.test(line)) { fence = !fence; continue; }
        if (fence) continue;
        const m = line.match(/^(#{2,4})\s+(.+)$/);
        if (!m) continue;
        n++;
        const { text, id } = splitAnchor(m[2]);
        const split = m[1] === '##' ? splitKicker(text) : { kicker: null, title: text };
        const kicker = split.kicker;
        const title = split.title.replace(/`/g, '');
        out.push({ level: m[1].length as 2 | 3 | 4, id: id ?? `s-${n}`, title, kicker });
    }
    return out;
}

/** The date in the file's `<!-- updated: YYYY-MM-DD -->` comment (not rendered), else null. */
export function updatedOf(markdown: string): string | null {
    return markdown.match(/<!--\s*updated:\s*(\d{4}-\d{2}-\d{2})\s*-->/)?.[1] ?? null;
}

/** The body without its leading `# title` line: the page's hero carries the title. */
export const withoutTitle = (markdown: string) => markdown.replace(/^\s*(<!--[\s\S]*?-->\s*)*#\s[^\n]*\n/, '');
