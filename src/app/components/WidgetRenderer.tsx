"use client";

import React, {
  Component,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useReducer,
  type ReactNode,
} from "react";

/* ── Error Boundary ─────────────────────────────────────────── */

interface EBProps { children: ReactNode; onError?: (err: Error) => void }
interface EBState { error: Error | null }

class WidgetErrorBoundary extends Component<EBProps, EBState> {
  state: EBState = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(err: Error) { this.props.onError?.(err); }
  render() {
    if (this.state.error) {
      return (
        <div className="wr-error">
          <div className="wr-error-icon">!</div>
          <p className="wr-error-msg">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ── Scope: what every widget gets for free ──────────────────── */

const createElement = React.createElement;
const Fragment = React.Fragment;

const SCOPE: Record<string, unknown> = {
  React,
  createElement,
  Fragment,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useReducer,
};

const SCOPE_KEYS = Object.keys(SCOPE);
const SCOPE_VALUES = Object.values(SCOPE);

/* ── Compile widget code string → React component ───────────── */

function compileWidget(code: string): React.ComponentType | null {
  try {
    // The code should define a function Widget() { ... } and we append return Widget
    const fn = new Function(...SCOPE_KEYS, code);
    const result = fn(...SCOPE_VALUES);

    if (typeof result === "function") return result;

    console.error("Widget code did not return a component function");
    return null;
  } catch (err) {
    console.error("Widget compile error:", err);
    return null;
  }
}

/* ── Renderer ────────────────────────────────────────────────── */

export default function WidgetRenderer({ code }: { code: string }) {
  const compiled = useMemo(() => compileWidget(code), [code]);

  if (!compiled) {
    return (
      <div className="wr-error">
        <div className="wr-error-icon">!</div>
        <p className="wr-error-msg">Failed to compile widget</p>
      </div>
    );
  }

  const WidgetComponent = compiled;

  return (
    <WidgetErrorBoundary>
      <div className="wr-root">
        <WidgetComponent />
      </div>
    </WidgetErrorBoundary>
  );
}
