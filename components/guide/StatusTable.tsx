import React from 'react';

// R53: every table of the guide: a dark rounded card, small uppercase grey headers, thin lines between rows, cells
// wrap. A cell that starts with 存 / 不存 (Stored / Not stored) shows that word as a badge: green for stored, grey for
// not, the rest of the cell as plain grey text (the data storage table, #data-storage).
export default function StatusTable({ children }: { children: React.ReactNode }) {
    return (
        <div className="hatch my-5">
            <div className="card overflow-x-auto">
                <table className="data-table guide-table">{children}</table>
            </div>
        </div>
    );
}

const BADGE = /^(不存|存|Not stored|Stored)/;

/** The badge word at the start of a cell, if any, and the rest. */
export function badgeOf(text: string): { badge: string; stored: boolean; rest: string } | null {
    const m = text.match(BADGE);
    if (!m) return null;
    return { badge: m[1], stored: m[1] === '存' || m[1] === 'Stored', rest: text.slice(m[1].length).trim() };
}

export function StatusBadge({ stored, children }: { stored: boolean; children: React.ReactNode }) {
    return <span className={stored ? 'pill is-up' : 'pill'} data-badge={stored ? 'stored' : 'not-stored'}>{children}</span>;
}
