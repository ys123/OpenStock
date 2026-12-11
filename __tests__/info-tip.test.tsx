// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import zh from '@/messages/zh.json';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import InfoTip from '@/components/ui/info-tip';

// R51 B174: hover opens after ~150 ms and closes on leave; keyboard focus opens and Esc closes; click toggles;
// aria-label; one open at a time. (React's onPointerEnter/Leave listen to pointerover/pointerout.)
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (ui: React.ReactNode) => act(() => root.render(<NextIntlClientProvider locale="zh" messages={zh}>{ui}</NextIntlClientProvider>));
const content = () => document.querySelectorAll('[data-infotip-content]');
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-infotip]')];
const pointer = (el: Element, type: string) => act(() => { el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' })); });

beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
});

describe('InfoTip (B174)', () => {
    it('has an aria-label and stays closed until asked', async () => {
        await render(<InfoTip label="总回报" guide="total-return">怎么算的</InfoTip>);
        expect(buttons()[0].getAttribute('aria-label')).toBe('说明：总回报');
        expect(content()).toHaveLength(0);
    });

    it('opens on hover after a short delay and closes when the pointer leaves', async () => {
        await render(<InfoTip label="总回报">怎么算的</InfoTip>);
        const b = buttons()[0];
        pointer(b, 'pointerover');
        await act(async () => { vi.advanceTimersByTime(100); });
        expect(content()).toHaveLength(0);
        await act(async () => { vi.advanceTimersByTime(60); });
        expect(content()).toHaveLength(1);
        expect(document.body.textContent).toContain('怎么算的');
        pointer(b, 'pointerout');
        await act(async () => { vi.advanceTimersByTime(200); });
        expect(content()).toHaveLength(0);
    });

    it('toggles on click and shows the guide link', async () => {
        await render(<InfoTip label="总回报" guide="total-return">怎么算的</InfoTip>);
        const b = buttons()[0];
        await act(async () => { b.click(); });
        expect(content()).toHaveLength(1);
        expect(document.querySelector('[data-infotip-content] a')?.getAttribute('href')).toBe('/guide#total-return');
        await act(async () => { b.click(); });
        expect(content()).toHaveLength(0);
    });

    it('opens on keyboard focus and closes on Esc', async () => {
        await render(<InfoTip label="总回报">怎么算的</InfoTip>);
        const b = buttons()[0];
        const matches = b.matches.bind(b);
        b.matches = (sel: string) => sel === ':focus-visible' || matches(sel);
        await act(async () => { b.focus(); });
        expect(content()).toHaveLength(1);
        await act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        expect(content()).toHaveLength(0);
    });

    it('keeps only one open at a time', async () => {
        await render(<><InfoTip label="A">a</InfoTip><InfoTip label="B">b</InfoTip></>);
        const [a, b] = buttons();
        await act(async () => { a.click(); });
        await act(async () => { b.click(); });
        expect(content()).toHaveLength(1);
        expect(content()[0].textContent).toContain('b');
    });
});
