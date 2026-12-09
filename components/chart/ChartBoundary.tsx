'use client';

import { Component, type ReactNode } from 'react';

// If the chart code fails to load or draw, only the chart's box says so; the rest of the page keeps working (B85).
export default class ChartBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: unknown) {
        console.warn('[chart] failed to load or draw', error instanceof Error ? error.message : error);
    }
    render() {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}
