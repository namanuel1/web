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
import Chart from "./Chart";

/* ── Error Boundary ─────────────────────────────────────────── */

interface EBProps {
  children: ReactNode;
  onError?: (err: Error) => void;
  onRetry?: () => void;
  isFixing?: boolean;
}
interface EBState { error: Error | null }

class WidgetErrorBoundary extends Component<EBProps, EBState> {
  state: EBState = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(err: Error) { this.props.onError?.(err); }

  // Allow parent to reset the error state after a fix
  resetError() { this.setState({ error: null }); }

  render() {
    if (this.state.error) {
      return (
        <div className="wr-error">
          <div className="wr-error-icon">!</div>
          <p className="wr-error-msg">{this.state.error.message}</p>
          {this.props.isFixing ? (
            <p className="wr-error-fixing">Auto-fixing...</p>
          ) : this.props.onRetry ? (
            <button className="wr-error-retry" onClick={this.props.onRetry}>
              Auto-fix with AI
            </button>
          ) : null}
        </div>
      );
    }
    return this.props.children;
  }
}

/* ── Persistent widget state (localStorage + API backed) ─────── */

import { apiPut } from "@/lib/api-client";
import { getClientAuth } from "@/lib/firebase";

const DEBOUNCE_LS = 400;
const DEBOUNCE_API = 2000;
const lsTimers = new Map<string, ReturnType<typeof setTimeout>>();
const apiTimers = new Map<string, ReturnType<typeof setTimeout>>();

function readBlob(widgetId: string, serverState?: Record<string, unknown>): Record<string, unknown> {
  // Server state is the source of truth (from Firestore)
  if (serverState && Object.keys(serverState).length > 0) {
    // Update localStorage cache with server data
    try {
      localStorage.setItem(`ws:${widgetId}`, JSON.stringify(serverState));
    } catch { /* ignore */ }
    return { ...serverState };
  }

  // Fall back to localStorage only if no server state provided
  try {
    const raw = localStorage.getItem(`ws:${widgetId}`);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }

  return {};
}

function writeBlob(widgetId: string, blob: Record<string, unknown>, dashboardId?: string) {
  // Write-through localStorage cache (fast)
  const storageKey = `ws:${widgetId}`;
  if (lsTimers.has(storageKey)) clearTimeout(lsTimers.get(storageKey)!);
  lsTimers.set(
    storageKey,
    setTimeout(() => {
      localStorage.setItem(storageKey, JSON.stringify(blob));
      lsTimers.delete(storageKey);
    }, DEBOUNCE_LS),
  );

  // Persist to API (debounced, slower)
  if (dashboardId) {
    const apiKey = `api:${dashboardId}:${widgetId}`;
    if (apiTimers.has(apiKey)) clearTimeout(apiTimers.get(apiKey)!);
    apiTimers.set(
      apiKey,
      setTimeout(() => {
        apiPut(`/dashboards/${dashboardId}/widget-state/${widgetId}`, { state: blob }).catch(
          (e) => console.error("Failed to save widget state:", e),
        );
        apiTimers.delete(apiKey);
      }, DEBOUNCE_API),
    );
  }
}

function createUseWidgetState(widgetId: string, dashboardId?: string, serverState?: Record<string, unknown>) {
  const blobRef = { current: readBlob(widgetId, serverState) };

  return function useWidgetState<T>(key: string, defaultValue: T): [T, (v: T | ((prev: T) => T)) => void] {
    const initial = key in blobRef.current ? (blobRef.current[key] as T) : defaultValue;
    const [value, setValue] = useState<T>(initial);

    const setter = useCallback(
      (v: T | ((prev: T) => T)) => {
        setValue((prev) => {
          const next = typeof v === "function" ? (v as (prev: T) => T)(prev) : v;
          blobRef.current[key] = next;
          writeBlob(widgetId, { ...blobRef.current }, dashboardId);
          return next;
        });
      },
      [key],
    );

    return [value, setter];
  };
}

/* ── Scope: what every widget gets for free ──────────────────── */

const createElement = React.createElement;
const Fragment = React.Fragment;

const BASE_SCOPE: Record<string, unknown> = {
  React,
  createElement,
  Fragment,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useReducer,
  Chart,
};

async function buildProxyInit(init?: RequestInit): Promise<RequestInit> {
  const headers = new Headers(init?.headers);
  const currentUser = getClientAuth().currentUser;
  if (currentUser && !headers.has("x-firebase-auth")) {
    const idToken = await currentUser.getIdToken();
    headers.set("x-firebase-auth", `Bearer ${idToken}`);
  }

  return {
    credentials: "same-origin",
    ...init,
    headers,
  };
}

async function proxyFetch(input: string, init?: RequestInit): Promise<Response> {
  let target = input;
  try {
    const parsed = new URL(input, window.location.origin);
    if (parsed.origin === window.location.origin) {
      return fetch(parsed.toString(), init);
    }
    target = parsed.toString();
  } catch {
    return fetch(input, init);
  }

  const proxyUrl = `/api/proxy?url=${encodeURIComponent(target)}`;
  return fetch(proxyUrl, await buildProxyInit(init));
}

async function configuredFetch(
  _preferenceId: string,
  input: string,
  init?: RequestInit,
): Promise<Response> {
  return proxyFetch(input, init);
}

/* ── Compile widget code string → React component ───────────── */

function compileWidget(code: string, widgetId: string, dashboardId?: string, serverState?: Record<string, unknown>): React.ComponentType | null {
  try {
    const useWidgetState = createUseWidgetState(widgetId, dashboardId, serverState);
    const scope = { ...BASE_SCOPE, useWidgetState, proxyFetch, configuredFetch };
    const scopeKeys = Object.keys(scope);
    const scopeValues = Object.values(scope);

    const fn = new Function(...scopeKeys, code);
    const result = fn(...scopeValues);

    if (typeof result === "function") return result;

    console.error("Widget code did not return a component function");
    return null;
  } catch (err) {
    console.error("Widget compile error:", err);
    return null;
  }
}

/* ── Renderer ────────────────────────────────────────────────── */

interface WidgetRendererProps {
  code: string;
  widgetId: string;
  dashboardId?: string;
  serverWidgetState?: Record<string, unknown>;
  onRuntimeError?: (error: string, code: string) => void;
  isFixing?: boolean;
}

export default function WidgetRenderer({ code, widgetId, dashboardId, serverWidgetState, onRuntimeError, isFixing }: WidgetRendererProps) {
  const boundaryRef = useRef<WidgetErrorBoundary>(null);
  const lastCodeRef = useRef(code);

  // Reset error boundary when code changes (i.e. after a fix)
  useEffect(() => {
    if (code !== lastCodeRef.current) {
      lastCodeRef.current = code;
      boundaryRef.current?.resetError();
    }
  }, [code]);

  const compiled = useMemo(
    () => compileWidget(code, widgetId, dashboardId, serverWidgetState),
    [code, widgetId, dashboardId, serverWidgetState],
  );

  const handleError = useCallback((err: Error) => {
    // Don't auto-report if already fixing
    if (!isFixing && onRuntimeError) {
      onRuntimeError(err.message, code);
    }
  }, [code, isFixing, onRuntimeError]);

  const handleRetry = useCallback(() => {
    if (onRuntimeError) {
      onRuntimeError("Widget crashed at runtime", code);
    }
  }, [code, onRuntimeError]);

  if (!compiled) {
    return (
      <div className="wr-error">
        <div className="wr-error-icon">!</div>
        <p className="wr-error-msg">Failed to compile widget</p>
        {isFixing ? (
          <p className="wr-error-fixing">Auto-fixing...</p>
        ) : onRuntimeError ? (
          <button className="wr-error-retry" onClick={() => onRuntimeError("Failed to compile widget", code)}>
            Auto-fix with AI
          </button>
        ) : null}
      </div>
    );
  }

  const WidgetComponent = compiled;

  return (
    <WidgetErrorBoundary ref={boundaryRef} onError={handleError} onRetry={handleRetry} isFixing={isFixing}>
      <div className="wr-root">
        <WidgetComponent />
      </div>
    </WidgetErrorBoundary>
  );
}
