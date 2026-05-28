"use client";

import { startTransition, useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import Widget, { WidgetData } from "./Widget";
import PromptBar, { type PromptAttachment } from "./PromptBar";
import { trackEvent, trackWorkspaceEngaged } from "@/lib/analytics/client";
import { inferLayoutAction } from "@/lib/analytics/events";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut, apiStream } from "@/lib/api-client";
import { buildDashboardContext } from "@/lib/dashboard-context";
import { shouldRequireEmailVerification } from "@/lib/email-verification";
import type { SavedWidget } from "@/lib/saved-widgets";
import {
  appendActivity,
  buildMemoryContext,
  EMPTY_DASHBOARD_MEMORY,
  normalizeDashboardMemory,
  type ActivitySummary,
  type DashboardMemory,
} from "@/lib/dashboard-memory";
import { resolveDashboardRequest, type ResolutionResult } from "@/lib/request-intent";
import { useAuthStore } from "@/store/auth-store";
import {
  checkPlanAccess,
  getAccessMessage,
  hasIntroSearchCredit,
  useSubscription,
} from "@/lib/subscription";
import {
  logSignupQueryError,
  logSignupQueryStep,
  logSignupQueryWarn,
} from "@/lib/signup-query-logger";
import {
  hasSeenOnboarding,
  markOnboardingSeen,
  WorkspaceOnboarding,
} from "@/app/dashboards/components/OnboardingTour";

const STORAGE = "canvas-widgets";
const GRID = 20;
const MIN_Z = 0.15;
const MAX_Z = 4;
const SNAP_T = 4;
const LOCAL_WIDGET_CACHE_DEBOUNCE_MS = 250;
const DASHBOARD_SAVE_DEBOUNCE_MS = 1500;

function uid() {
  return `w_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function snap(v: number) {
  return Math.round(v / GRID) * GRID;
}

type Guide = { axis: "h" | "v"; pos: number };

type Ix =
  | { t: "none" }
  | { t: "pan"; sx: number; sy: number; px: number; py: number }
  | { t: "drag"; id: string; sx: number; sy: number; wx: number; wy: number }
  | { t: "resize"; id: string; sx: number; sy: number; ww: number; wh: number };

type InkTool = "select" | "pen";

type InkPoint = { x: number; y: number };

type CanvasInkStroke = {
  id: string;
  color: string;
  width: number;
  points: InkPoint[];
};

interface DashboardProps {
  dashboardId: string;
  initialWidgets: WidgetData[];
  initialWidgetState?: Record<string, Record<string, unknown>>;
  initialCanvasInk?: CanvasInkStroke[];
  initialMemory?: DashboardMemory;
  readOnly?: boolean;
  widgetProxyBaseUrl?: string;
  widgetStorageNamespace?: string;
  topRightControls?: ReactNode;
  hidePromptBar?: boolean;
}

type ClarificationState = {
  question: string;
  context: string | null;
  messageHistory: Array<{ role: "user" | "assistant"; content: string }>;
  widgetId: string | null;
};

type SavedWidgetsResponse = {
  savedWidgets: SavedWidget[];
};

function appendThinkingLine(previous: string, nextLine: string): string {
  const line = nextLine.trim();
  if (!line) return previous;
  const lastLine = previous.split("\n").pop()?.trim();
  if (lastLine === line) return previous;
  return previous ? `${previous}\n${line}` : line;
}

function getToolStatusMessage(tool: unknown, summary: unknown): string | null {
  if (typeof summary === "string" && summary.trim()) {
    return summary.trim();
  }
  if (tool === "web_search") return "Searching the web...";
  if (tool === "fetch_url") return "Checking a source...";
  return null;
}

function blurActiveEditor() {
  const active = document.activeElement;
  if (
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLInputElement ||
    (active instanceof HTMLElement && active.isContentEditable)
  ) {
    active.blur();
  }
}

function readStoredWidgetState(
  widgetId: string,
  fallback?: Record<string, unknown>,
): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(`ws:${widgetId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    }
  } catch {
    // Ignore malformed local cache and fall back to known state.
  }

  return fallback ? { ...fallback } : {};
}

function isEditingTarget(target: HTMLElement) {
  return !!target.closest(".tw-root");
}

function isEditableKeyboardTarget(target: EventTarget | null) {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }

  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return true;
    if (target.closest("[contenteditable='true'], .ProseMirror, .tw-root")) return true;
  }

  const active = document.activeElement;
  return !!(
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLElement && (
      active.isContentEditable ||
      !!active.closest("[contenteditable='true'], .ProseMirror, .tw-root")
    ))
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function distanceBetweenPoints(a: InkPoint, b: InkPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpointBetweenPoints(a: InkPoint, b: InkPoint): InkPoint {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

function rectanglesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  padding = 40,
) {
  return !(
    a.x + a.w + padding <= b.x ||
    b.x + b.w + padding <= a.x ||
    a.y + a.h + padding <= b.y ||
    b.y + b.h + padding <= a.y
  );
}

function findOpenWidgetPlacement(
  widgets: WidgetData[],
  preferredCenter: { x: number; y: number },
  size: { w: number; h: number },
) {
  const baseX = snap(preferredCenter.x - size.w / 2);
  const baseY = snap(preferredCenter.y - size.h / 2);
  const candidateAt = (x: number, y: number) => ({ x: snap(x), y: snap(y), w: size.w, h: size.h });

  const directions = [
    [0, 0],
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ] as const;

  for (let ring = 0; ring <= 6; ring += 1) {
    const distance = ring * 120;
    for (const [dx, dy] of directions) {
      const candidate = candidateAt(baseX + dx * distance, baseY + dy * distance);
      const overlaps = widgets.some((widget) => rectanglesOverlap(candidate, widget.layout));
      if (!overlaps) return candidate;
    }
  }

  return candidateAt(baseX + 140, baseY + 140);
}

type GenerationMessage = { role: "user" | "assistant"; content: string };
type GenerationAnalyticsContext = {
  hasAttachments: boolean;
  selectedContext: boolean;
  editingMode: "create" | "edit_widget" | "clarification";
};
type AiResolutionResponse =
  | { action: "create_new" }
  | { action: "ask_click"; reason: string }
  | { action: "edit_widget" | "edit_text" | "edit_text_layout"; targetId: string };

function buildUserMessage(
  prompt: string,
  attachments: PromptAttachment[],
): string {
  if (attachments.length === 0) {
    return prompt;
  }

  const attachedFiles = attachments
    .map((attachment) => {
      const header = [
        `File: ${attachment.name}`,
        `Type: ${attachment.mimeType || "text/plain"}`,
        `Size: ${attachment.size} bytes`,
      ].join(" | ");

      return [
        `<attached_file>`,
        header,
        attachment.content,
        `</attached_file>`,
      ].join("\n");
    })
    .join("\n\n");

  return [
    prompt,
    "User-provided attached file contents are included below. Use them as source material when they are relevant to the task.",
    attachedFiles,
  ].join("\n\n");
}

export default function Dashboard({
  dashboardId,
  initialWidgets,
  initialWidgetState,
  initialCanvasInk,
  initialMemory,
  readOnly = false,
  widgetProxyBaseUrl,
  widgetStorageNamespace,
  topRightControls,
  hidePromptBar = false,
}: DashboardProps) {
  const user = useAuthStore((s) => s.user);
  const subscriptionUserId = !readOnly && user && !shouldRequireEmailVerification(user)
    ? user.uid
    : null;
  const { subscription, loading: subscriptionLoading } = useSubscription(subscriptionUserId);
  const noop = useCallback(() => {}, []);
  const [mounted, setMounted] = useState(false);
  const [widgets, setWidgets] = useState<WidgetData[]>(initialWidgets);
  const [canvasInk, setCanvasInk] = useState<CanvasInkStroke[]>(initialCanvasInk || []);
  const [memory, setMemory] = useState<DashboardMemory>(normalizeDashboardMemory(initialMemory || EMPTY_DASHBOARD_MEMORY));
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [clarification, setClarification] = useState<ClarificationState | null>(null);
  const [hasFailureState, setHasFailureState] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [acting, setActing] = useState(false);
  const [space, setSpace] = useState(false);
  const [fixingWidgets, setFixingWidgets] = useState<Set<string>>(new Set());
  const [textFocusId, setTextFocusId] = useState<string | null>(null);
  const [widgetState, setWidgetState] = useState<Record<string, Record<string, unknown>>>(initialWidgetState || {});
  const [savedWidgets, setSavedWidgets] = useState<SavedWidget[]>([]);
  const [savedWidgetsOpen, setSavedWidgetsOpen] = useState(false);
  const [savedWidgetsLoading, setSavedWidgetsLoading] = useState(false);
  const [savingWidgetId, setSavingWidgetId] = useState<string | null>(null);
  const [deletingSavedWidgetId, setDeletingSavedWidgetId] = useState<string | null>(null);
  const [inkTool, setInkTool] = useState<InkTool>("select");
  const [, setIsDrawing] = useState(false);
  const [toolbarOpen, setToolbarOpen] = useState(false);
  const [introSearchConsumed, setIntroSearchConsumed] = useState(false);
  const [showWorkspaceOnboarding, setShowWorkspaceOnboarding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inkControlsRef = useRef<HTMLDivElement>(null);
  const ix = useRef<Ix>({ t: "none" });
  const inkGesture = useRef<{ pointerId: number; strokeId: string } | null>(null);
  const touchPointers = useRef<Map<number, InkPoint>>(new Map());
  const touchGesture = useRef<{
    startDistance: number;
    startZoom: number;
    worldMidpoint: InkPoint;
  } | null>(null);
  const raf = useRef(0);
  const hasPlanAccess = checkPlanAccess(subscription);
  const introSearchAvailable = hasIntroSearchCredit(subscription) && !introSearchConsumed;
  const hasAiAccess = hasPlanAccess || introSearchAvailable;
  const effectiveSubscription = useMemo(
    () => (
      introSearchConsumed && subscription
        ? { ...subscription, introSearchUsed: true }
        : subscription
    ),
    [introSearchConsumed, subscription],
  );
  const aiAccessMessage = subscriptionLoading
    ? "Checking your plan access. Try again in a moment."
    : getAccessMessage(effectiveSubscription);

  // Mirrors for stable callbacks
  const wRef = useRef(widgets);
  useEffect(() => { wRef.current = widgets; }, [widgets]);
  const inkRef = useRef(canvasInk);
  useEffect(() => { inkRef.current = canvasInk; }, [canvasInk]);
  const memoryRef = useRef(memory);
  useEffect(() => { memoryRef.current = memory; }, [memory]);
  const pRef = useRef(pan);
  useEffect(() => { pRef.current = pan; }, [pan]);
  const zRef = useRef(zoom);
  useEffect(() => { zRef.current = zoom; }, [zoom]);
  const spRef = useRef(space);
  useEffect(() => { spRef.current = space; }, [space]);

  // Mark mounted
  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    setIntroSearchConsumed(false);
  }, [subscriptionUserId, subscription?.introSearchUsed]);

  useEffect(() => {
    if (readOnly || !mounted || !user || widgets.length > 0 || canvasInk.length > 0) return;
    if (!hasSeenOnboarding("workspace", user.uid)) {
      setShowWorkspaceOnboarding(true);
    }
  }, [canvasInk.length, mounted, readOnly, user, widgets.length]);

  const closeWorkspaceOnboarding = useCallback(() => {
    if (user) {
      markOnboardingSeen("workspace", user.uid);
    }
    setShowWorkspaceOnboarding(false);
  }, [user]);

  const consumeIntroSearchIfNeeded = useCallback(() => {
    if (!hasPlanAccess && introSearchAvailable) {
      setIntroSearchConsumed(true);
    }
  }, [hasPlanAccess, introSearchAvailable]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const root = document.documentElement;
    const viewport = window.visualViewport;

    const updateVisualViewportOffsets = () => {
      const layoutHeight = Math.max(root.clientHeight, window.innerHeight);
      const viewportTop = viewport ? Math.max(viewport.offsetTop, 0) : 0;
      const viewportBottom = viewport
        ? Math.max(layoutHeight - viewport.height - viewport.offsetTop, 0)
        : 0;

      root.style.setProperty("--visual-viewport-offset-top", `${viewportTop}px`);
      root.style.setProperty("--visual-viewport-offset-bottom", `${viewportBottom}px`);
    };

    updateVisualViewportOffsets();
    viewport?.addEventListener("resize", updateVisualViewportOffsets);
    viewport?.addEventListener("scroll", updateVisualViewportOffsets);
    window.addEventListener("resize", updateVisualViewportOffsets);

    return () => {
      viewport?.removeEventListener("resize", updateVisualViewportOffsets);
      viewport?.removeEventListener("scroll", updateVisualViewportOffsets);
      window.removeEventListener("resize", updateVisualViewportOffsets);
      root.style.setProperty("--visual-viewport-offset-top", "0px");
      root.style.setProperty("--visual-viewport-offset-bottom", "0px");
    };
  }, []);

  const loadSavedWidgets = useCallback(async () => {
    if (readOnly) {
      setSavedWidgets([]);
      return;
    }
    setSavedWidgetsLoading(true);
    try {
      const data = await apiGet<SavedWidgetsResponse>("/saved-widgets");
      setSavedWidgets(data.savedWidgets || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load saved widgets");
    } finally {
      setSavedWidgetsLoading(false);
    }
  }, [readOnly]);

  useEffect(() => {
    if (readOnly) return;
    void loadSavedWidgets();
  }, [loadSavedWidgets, readOnly]);

  useEffect(() => {
    if (!toolbarOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (!inkControlsRef.current?.contains(target)) {
        setToolbarOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolbarOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [toolbarOpen]);

  // Persist dashboard changes without doing heavy work on every pointer move or keystroke.
  const pendingLocalSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingApiSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const widgetsRef = useRef(widgets);

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);

  useEffect(() => {
    if (!mounted || readOnly) return;

    if (pendingLocalSave.current) clearTimeout(pendingLocalSave.current);
    pendingLocalSave.current = setTimeout(() => {
      pendingLocalSave.current = null;
      try {
        localStorage.setItem(STORAGE, JSON.stringify(widgetsRef.current));
      } catch (error) {
        console.error("Failed to cache dashboard widgets locally:", error);
      }
    }, LOCAL_WIDGET_CACHE_DEBOUNCE_MS);

    return () => {
      if (pendingLocalSave.current) clearTimeout(pendingLocalSave.current);
    };
  }, [mounted, readOnly, widgets]);

  useEffect(() => {
    if (!mounted || readOnly) return;

    if (pendingApiSave.current) clearTimeout(pendingApiSave.current);
    pendingApiSave.current = setTimeout(() => {
      pendingApiSave.current = null;
      apiPut(`/dashboards/${dashboardId}`, { widgets: widgetsRef.current, canvasInk: inkRef.current }).catch((e) =>
        console.error("Failed to save dashboard:", e),
      );
    }, DASHBOARD_SAVE_DEBOUNCE_MS);

    return () => {
      if (pendingApiSave.current) clearTimeout(pendingApiSave.current);
    };
  }, [canvasInk, dashboardId, mounted, readOnly, widgets]);

  // Flush pending save on unmount (navigating away from dashboard)
  useEffect(() => {
    if (readOnly) return;
    return () => {
      if (pendingLocalSave.current) {
        clearTimeout(pendingLocalSave.current);
        pendingLocalSave.current = null;
        try {
          localStorage.setItem(STORAGE, JSON.stringify(widgetsRef.current));
        } catch (error) {
          console.error("Failed to cache dashboard widgets locally:", error);
        }
      }
      if (pendingApiSave.current) {
        clearTimeout(pendingApiSave.current);
        pendingApiSave.current = null;
        apiPut(`/dashboards/${dashboardId}`, { widgets: widgetsRef.current, canvasInk: inkRef.current }).catch((e) =>
          console.error("Failed to save on unmount:", e),
        );
      }
    };
  }, [dashboardId, readOnly]);

  const recordActivity = useCallback(async (activity: ActivitySummary) => {
    const nextMemory = appendActivity(memoryRef.current, activity);
    setMemory(nextMemory);

    try {
      await apiPost(`/dashboards/${dashboardId}/memory/activity`, { activity });
    } catch (error) {
      console.error("Failed to record dashboard memory activity:", error);
    }
  }, [dashboardId]);

  // Space key
  useEffect(() => {
    const d = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isEditableKeyboardTarget(e.target)) {
        e.preventDefault();
        setSpace(true);
      }
    };
    const u = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    window.addEventListener("keydown", d);
    window.addEventListener("keyup", u);
    return () => { window.removeEventListener("keydown", d); window.removeEventListener("keyup", u); };
  }, []);

  // Cmd+0 to reset view
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);

  // Scroll zoom
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fn = (e: WheelEvent) => {
      e.preventDefault();
      const f = e.deltaY > 0 ? 0.92 : 1.08;
      setZoom(prev => {
        const next = Math.min(MAX_Z, Math.max(MIN_Z, prev * f));
        const r = el.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const ratio = next / prev;
        setPan(p => ({ x: mx - ratio * (mx - p.x), y: my - ratio * (my - p.y) }));
        return next;
      });
    };
    el.addEventListener("wheel", fn, { passive: false });
    return () => el.removeEventListener("wheel", fn);
  }, []);

  // Alignment guides
  function calcGuides(id: string, x: number, y: number, w: number, h: number): Guide[] {
    const out: Guide[] = [];
    const me = { l: x, r: x + w, cx: x + w / 2, t: y, b: y + h, cy: y + h / 2 };
    for (const o of wRef.current) {
      if (o.id === id) continue;
      const ol = o.layout;
      const them = { l: ol.x, r: ol.x + ol.w, cx: ol.x + ol.w / 2, t: ol.y, b: ol.y + ol.h, cy: ol.y + ol.h / 2 };
      for (const mk of ["l", "r", "cx"] as const) {
        for (const tk of ["l", "r", "cx"] as const) {
          if (Math.abs(me[mk] - them[tk]) < SNAP_T) out.push({ axis: "v", pos: them[tk] });
        }
      }
      for (const mk of ["t", "b", "cy"] as const) {
        for (const tk of ["t", "b", "cy"] as const) {
          if (Math.abs(me[mk] - them[tk]) < SNAP_T) out.push({ axis: "h", pos: them[tk] });
        }
      }
    }
    const seen = new Set<string>();
    return out.filter(g => { const k = `${g.axis}${g.pos}`; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  const getWorldPoint = useCallback((clientX: number, clientY: number): InkPoint | null => {
    const bounds = ref.current?.getBoundingClientRect();
    if (!bounds) return null;

    const currentPan = pRef.current;
    const currentZoom = zRef.current;
    return {
      x: (clientX - bounds.left - currentPan.x) / currentZoom,
      y: (clientY - bounds.top - currentPan.y) / currentZoom,
    };
  }, []);

  const appendInkPoint = useCallback((strokeId: string, point: InkPoint) => {
    setCanvasInk((prev) => prev.map((stroke) => {
      if (stroke.id !== strokeId) return stroke;
      const lastPoint = stroke.points[stroke.points.length - 1];
      if (lastPoint && distanceBetweenPoints(lastPoint, point) < 3) {
        return stroke;
      }
      return { ...stroke, points: [...stroke.points, point] };
    }));
  }, []);

  const endInkStroke = useCallback((pointerId?: number) => {
    const activeStroke = inkGesture.current;
    if (!activeStroke) return;
    if (pointerId !== undefined && activeStroke.pointerId !== pointerId) return;

    inkGesture.current = null;
    setIsDrawing(false);
  }, []);

  const cancelCanvasInteraction = useCallback((keepShield = false) => {
    endInkStroke();
    ix.current = { t: "none" };
    setDragId(null);
    setGuides([]);
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    }
    setActing(keepShield);
  }, [endInkStroke]);

  const startTouchGesture = useCallback(() => {
    const points = Array.from(touchPointers.current.values());
    if (points.length !== 2) return false;

    const [a, b] = points;
    const worldMidpoint = getWorldPoint(
      (a.x + b.x) / 2,
      (a.y + b.y) / 2,
    );
    if (!worldMidpoint) return false;

    cancelCanvasInteraction(true);
    touchGesture.current = {
      startDistance: Math.max(distanceBetweenPoints(a, b), 1),
      startZoom: zRef.current,
      worldMidpoint,
    };
    return true;
  }, [cancelCanvasInteraction, getWorldPoint]);

  // --- Pointer handlers ---

  const down = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    const vp = ref.current!;
    const ws = wRef.current;
    const p = pRef.current;
    const isOverlay = !!t.closest(".cmd") || !!t.closest(".zoom-controls") || !!t.closest(".ink-controls");
    const isWidgetHandle = !!t.closest("[data-drag], [data-resize]");
    const isInteractive = t.closest("input, textarea, select, button, a, [contenteditable]");
    const isTouchGestureCandidate = e.pointerType === "touch" && !isOverlay && !isInteractive;

    if (isTouchGestureCandidate) {
      touchPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointers.current.size === 2 && startTouchGesture()) {
        try {
          vp.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failures and continue handling the gesture.
        }
        e.preventDefault();
        return;
      }
    }

    if (readOnly) {
      if ((e.button === 1 || !t.closest("[data-wid]")) && !isOverlay && !isInteractive) {
        ix.current = { t: "pan", sx: e.clientX, sy: e.clientY, px: p.x, py: p.y };
        setActing(true);
        vp.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
      return;
    }

    if (inkTool === "pen") {
      if (e.button !== 0 && e.pointerType !== "pen") return;
      if (isOverlay) return;

      const point = getWorldPoint(e.clientX, e.clientY);
      if (!point) return;

      const strokeId = `ink_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      inkGesture.current = { pointerId: e.pointerId, strokeId };
      setCanvasInk((prev) => [
        ...prev,
        {
          id: strokeId,
          color: "#E1CA96",
          width: 2.5,
          points: [point],
        },
      ]);
      setIsDrawing(true);
      setSelId(null);
      blurActiveEditor();
      vp.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    if (!isEditingTarget(t) || isWidgetHandle) {
      blurActiveEditor();
    }

    if (!t.closest("[data-wid]") && !isOverlay) {
      setSelId(null);
    }

    // Resize?
    const rh = t.closest("[data-resize]");
    if (rh) {
      const id = rh.getAttribute("data-resize")!;
      const w = ws.find(w => w.id === id);
      if (w) {
        blurActiveEditor();
        ix.current = { t: "resize", id, sx: e.clientX, sy: e.clientY, ww: w.layout.w, wh: w.layout.h };
        setActing(true); setSelId(id);
        vp.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
    }

    // Drag only from explicit handles so widget content stays interactive.
    const dh = t.closest("[data-drag]");
    if (dh && !spRef.current) {
      const id = dh.getAttribute("data-drag") || "";
      const w = ws.find(w => w.id === id);
      if (w) {
        ix.current = { t: "drag", id, sx: e.clientX, sy: e.clientY, wx: w.layout.x, wy: w.layout.y };
        setActing(true); setSelId(id); setDragId(id);
        vp.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
    }

    // Pan — but not when clicking on UI overlays or interactive elements inside widgets
    if ((e.button === 1 || spRef.current || !t.closest("[data-wid]")) && !isOverlay && !isInteractive) {
      ix.current = { t: "pan", sx: e.clientX, sy: e.clientY, px: p.x, py: p.y };
      setActing(true);
      vp.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  }, [getWorldPoint, inkTool, readOnly, startTouchGesture]);

  const move = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (touchPointers.current.has(e.pointerId)) {
      touchPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const activeTouchGesture = touchGesture.current;
    if (activeTouchGesture && touchPointers.current.size >= 2) {
      const [a, b] = Array.from(touchPointers.current.values());
      const midpoint = midpointBetweenPoints(a, b);
      const nextZoom = clamp(
        activeTouchGesture.startZoom * (
          Math.max(distanceBetweenPoints(a, b), 1) / activeTouchGesture.startDistance
        ),
        MIN_Z,
        MAX_Z,
      );

      setZoom(nextZoom);
      setPan({
        x: midpoint.x - activeTouchGesture.worldMidpoint.x * nextZoom,
        y: midpoint.y - activeTouchGesture.worldMidpoint.y * nextZoom,
      });
      e.preventDefault();
      return;
    }

    const activeStroke = inkGesture.current;
    if (activeStroke && activeStroke.pointerId === e.pointerId) {
      const point = getWorldPoint(e.clientX, e.clientY);
      if (!point) return;

      appendInkPoint(activeStroke.strokeId, point);
      e.preventDefault();
      return;
    }

    if (ix.current.t === "none") return;
    const cx = e.clientX, cy = e.clientY;
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const i = ix.current;
      if (i.t === "none") return;

      if (i.t === "pan") {
        setPan({ x: i.px + (cx - i.sx), y: i.py + (cy - i.sy) });
      } else if (i.t === "drag") {
        const z = zRef.current;
        const x = snap(i.wx + (cx - i.sx) / z);
        const y = snap(i.wy + (cy - i.sy) / z);
        setWidgets(prev => prev.map(w => w.id === i.id ? { ...w, layout: { ...w.layout, x, y } } : w));
        const w = wRef.current.find(w => w.id === i.id);
        if (w) setGuides(calcGuides(i.id, x, y, w.layout.w, w.layout.h));
      } else if (i.t === "resize") {
        const z = zRef.current;
        const w = snap(Math.max(180, i.ww + (cx - i.sx) / z));
        const h = snap(Math.max(120, i.wh + (cy - i.sy) / z));
        setWidgets(prev => prev.map(wg => wg.id === i.id ? { ...wg, layout: { ...wg.layout, w, h } } : wg));
      }
    });
  }, [appendInkPoint, getWorldPoint]);

  const up = useCallback((e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && touchPointers.current.has(e.pointerId)) {
      touchPointers.current.delete(e.pointerId);
      if (touchGesture.current && touchPointers.current.size < 2) {
        touchGesture.current = null;
        cancelCanvasInteraction(false);
      }
    }

    if (e) {
      endInkStroke(e.pointerId);
    } else {
      endInkStroke();
    }

    ix.current = { t: "none" };
    setActing(false);
    setDragId(null);
    setGuides([]);
    if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; }
  }, [cancelCanvasInteraction, endInkStroke]);

  const del = useCallback((id: string) => {
    const widget = wRef.current.find((item) => item.id === id);
    if (widget) {
      trackEvent("widget_delete", {
        widget_type: widget.type || "html",
        delete_surface: "toolbar",
      });
    }
    setWidgets(p => p.filter(w => w.id !== id));
    setWidgetState((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setEditId(p => p === id ? null : p);
    setSelId(p => p === id ? null : p);
    setTextFocusId(p => p === id ? null : p);
    try {
      localStorage.removeItem(`ws:${id}`);
    } catch {
      // Ignore local cleanup failures.
    }
  }, []);

  const edit = useCallback((id: string) => {
    setEditId(id);
    setSelId(id);
  }, []);

  const updateTextWidget = useCallback((id: string, text: string) => {
    startTransition(() => {
      setWidgets((prev) => prev.map((widget) => (
        widget.id === id
          ? {
              ...widget,
              code: text,
              description: text.trim() ? text.slice(0, 140) : "Empty text box",
            }
          : widget
      )));
    });
  }, []);

  const handleTextAutoFocusDone = useCallback((id: string) => {
    setTextFocusId((current) => current === id ? null : current);
  }, []);

  const createTextWidget = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    const cp = pRef.current;
    const cz = zRef.current;
    const width = 360;
    const height = 180;
    const cx = r ? (r.width / 2 - cp.x) / cz : 400;
    const cy = r ? (r.height / 2 - cp.y) / cz : 300;
    const id = uid();

    setWidgets((prev) => [
      ...prev,
      {
        id,
        title: "Text",
        description: "Empty text box",
        code: "",
        type: "text",
        layout: { x: snap(cx - width / 2), y: snap(cy - height / 2), w: width, h: height },
        savedWidgetId: null,
      },
    ]);
    setSelId(id);
    setEditId(null);
    setTextFocusId(id);
    trackEvent("text_annotation_create");
    trackWorkspaceEngaged("text_annotation_create");
  }, []);

  const ensureAiAccess = useCallback(() => {
    if (subscriptionLoading) {
      logSignupQueryWarn("query_blocked_subscription_loading");
      setError("Checking your plan access. Try again in a moment.");
      return false;
    }

    if (!hasAiAccess) {
      logSignupQueryWarn("query_blocked_no_ai_access", {
        subscription_status: effectiveSubscription?.subscriptionStatus ?? "none",
        intro_search_available: introSearchAvailable,
      });
      setError(getAccessMessage(effectiveSubscription));
      return false;
    }

    logSignupQueryStep("query_ai_access_confirmed", {
      plan_access: hasPlanAccess,
      intro_search_available: introSearchAvailable,
    });
    return true;
  }, [effectiveSubscription, hasAiAccess, hasPlanAccess, introSearchAvailable, subscriptionLoading]);

  const runTextEdit = useCallback(async (targetId: string, prompt: string) => {
    if (!ensureAiAccess()) {
      return;
    }

    logSignupQueryStep("query_text_edit_started");
    const target = wRef.current.find((widget) => widget.id === targetId && widget.type === "text");
    if (!target) {
      logSignupQueryWarn("query_text_edit_missing_target");
      setError("I couldn't find that text annotation anymore.");
      return;
    }

    setLoading(true);
    setError(null);
    setHasFailureState(false);
    setClarification(null);
    setThinking("Editing text annotation...");

    try {
      const data = await apiPost<{ text: string }>("/text-edit", {
        prompt,
        currentText: target.code,
        dashboardContext: buildDashboardContext(wRef.current, targetId, prompt),
      });

      if (!data.text || !data.text.trim()) {
        throw new Error("Text edit returned empty content");
      }

      setWidgets((prev) => prev.map((widget) => (
        widget.id === targetId
          ? {
              ...widget,
              code: data.text,
              description: data.text.trim() ? data.text.slice(0, 140) : "Empty text box",
            }
          : widget
      )));
      setSelId(targetId);
      setTextFocusId(null);
      trackEvent("text_annotation_edit");
      logSignupQueryStep("query_text_edit_completed");
    } catch (e) {
      logSignupQueryError("query_text_edit_failed", e);
      setError(e instanceof Error ? e.message : "Text edit failed");
      setHasFailureState(true);
    } finally {
      setLoading(false);
      consumeIntroSearchIfNeeded();
    }
  }, [consumeIntroSearchIfNeeded, ensureAiAccess]);

  const runTextLayoutEdit = useCallback((targetId: string, prompt: string) => {
    const layoutAction = inferLayoutAction(prompt);
    logSignupQueryStep("query_text_layout_edit_started", {
      layout_action: layoutAction,
    });
    const target = wRef.current.find((widget) => widget.id === targetId && widget.type === "text");
    if (!target) {
      logSignupQueryWarn("query_text_layout_edit_missing_target");
      setError("I couldn't find that text annotation anymore.");
      return;
    }

    const widgets = wRef.current;
    const xs = widgets.map((widget) => widget.layout.x);
    const ys = widgets.map((widget) => widget.layout.y);
    const rightEdges = widgets.map((widget) => widget.layout.x + widget.layout.w);
    const bottomEdges = widgets.map((widget) => widget.layout.y + widget.layout.h);
    const bounds = {
      minX: Math.min(...xs),
      maxX: Math.max(...rightEdges),
      minY: Math.min(...ys),
      maxY: Math.max(...bottomEdges),
    };

    const nextLayout = { ...target.layout };
    const lower = prompt.toLowerCase();
    let changed = false;

    if (/\b(bigger|larger)\b/.test(lower)) {
      nextLayout.w = snap(Math.max(180, nextLayout.w * 1.2));
      nextLayout.h = snap(Math.max(120, nextLayout.h * 1.2));
      changed = true;
    }
    if (/\b(smaller)\b/.test(lower)) {
      nextLayout.w = snap(Math.max(180, nextLayout.w * 0.85));
      nextLayout.h = snap(Math.max(120, nextLayout.h * 0.85));
      changed = true;
    }
    if (/\b(wider)\b/.test(lower)) {
      nextLayout.w = snap(Math.max(180, nextLayout.w * 1.2));
      changed = true;
    }
    if (/\b(narrower)\b/.test(lower)) {
      nextLayout.w = snap(Math.max(180, nextLayout.w * 0.85));
      changed = true;
    }
    if (/\b(taller)\b/.test(lower)) {
      nextLayout.h = snap(Math.max(120, nextLayout.h * 1.2));
      changed = true;
    }
    if (/\b(shorter)\b/.test(lower)) {
      nextLayout.h = snap(Math.max(120, nextLayout.h * 0.85));
      changed = true;
    }

    const hasMoveIntent = /\b(move|reposition|shift)\b/.test(lower);
    const width = Math.max(bounds.maxX - bounds.minX, nextLayout.w);
    const height = Math.max(bounds.maxY - bounds.minY, nextLayout.h);
    const horizontalTarget =
      /\bleft\b/.test(lower) ? "left" :
      /\bright\b/.test(lower) ? "right" :
      /\b(center|middle)\b/.test(lower) ? "center" :
      null;
    const verticalTarget =
      /\btop\b/.test(lower) ? "top" :
      /\bbottom\b/.test(lower) ? "bottom" :
      /\b(center|middle)\b/.test(lower) ? "center" :
      null;

    if (hasMoveIntent || horizontalTarget || verticalTarget) {
      let cx = nextLayout.x + nextLayout.w / 2;
      let cy = nextLayout.y + nextLayout.h / 2;

      if (horizontalTarget === "left") cx = bounds.minX + width * 0.16;
      if (horizontalTarget === "center") cx = bounds.minX + width * 0.5;
      if (horizontalTarget === "right") cx = bounds.minX + width * 0.84;

      if (verticalTarget === "top") cy = bounds.minY + height * 0.16;
      if (verticalTarget === "center") cy = bounds.minY + height * 0.5;
      if (verticalTarget === "bottom") cy = bounds.minY + height * 0.84;

      nextLayout.x = snap(clamp(cx - nextLayout.w / 2, bounds.minX - 200, bounds.maxX + 200));
      nextLayout.y = snap(clamp(cy - nextLayout.h / 2, bounds.minY - 200, bounds.maxY + 200));
      changed = true;
    }

    if (!changed) {
      logSignupQueryWarn("query_text_layout_edit_no_change", {
        layout_action: layoutAction,
      });
      setError("I understood that as a layout change, but I need something like left, right, top, bottom, bigger, smaller, wider, or taller.");
      setHasFailureState(true);
      return;
    }

    setWidgets((prev) => prev.map((widget) => (
      widget.id === targetId
        ? { ...widget, layout: nextLayout }
        : widget
    )));
    setSelId(targetId);
    setTextFocusId(null);
    setError(null);
    setHasFailureState(false);
    trackEvent("text_annotation_layout_change", {
      layout_action: layoutAction,
    });
    logSignupQueryStep("query_text_layout_edit_completed", {
      layout_action: layoutAction,
    });
  }, []);

  // Auto-fix: send the error + broken code to AI, get a fixed version
  const autoFix = useCallback(async (widgetId: string, errorMsg: string, brokenCode: string) => {
    // Prevent multiple fix attempts for the same widget
    if (fixingWidgets.has(widgetId)) return;
    setFixingWidgets(prev => new Set(prev).add(widgetId));

    const widget = wRef.current.find(w => w.id === widgetId);
    if (!widget) {
      setFixingWidgets(prev => { const s = new Set(prev); s.delete(widgetId); return s; });
      return;
    }

    try {
      const fixPrompt = `The widget "${widget.title}" crashed with this error:\n\n${errorMsg}\n\nHere is the broken JSX code:\n\`\`\`\n${brokenCode}\n\`\`\`\n\nFix the code so it doesn't crash. Keep the same functionality and appearance. Only fix the error — do not redesign the widget.`;

      const res = await apiStream("/generate", {
        prompt: fixPrompt,
        dashboardContext: buildDashboardContext(wRef.current, widgetId, fixPrompt),
        dashboardMemory: buildMemoryContext(memoryRef.current, fixPrompt, widgetId),
        widgetId,
      });

      if (!res.body) {
        setFixingWidgets(prev => { const s = new Set(prev); s.delete(widgetId); return s; });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          let evt;
          try { evt = JSON.parse(line.slice(6)); } catch { continue; }

          if (evt.type === "result") {
            // Update the widget code in-place
            setWidgets(p => p.map(w => w.id === widgetId ? {
              ...w,
              code: evt.code || w.code,
              type: evt.widgetType || w.type,
            } : w));
            trackEvent("widget_autofix", {
              result_status: "success",
              widget_type: widget.type || "html",
            });
          }
        }
      }
    } catch (e) {
      console.error("Auto-fix failed:", e);
      trackEvent("widget_autofix", {
        result_status: "failure",
        widget_type: widget.type || "html",
      });
    } finally {
      setFixingWidgets(prev => { const s = new Set(prev); s.delete(widgetId); return s; });
    }
  }, [fixingWidgets]);

  const runGeneration = useCallback(async (
    prompt: string,
    messages?: GenerationMessage[],
    targetWidgetId: string | null = editId,
    analyticsContext: GenerationAnalyticsContext = {
      hasAttachments: false,
      selectedContext: Boolean(selId),
      editingMode: editId ? "edit_widget" : "create",
    },
  ) => {
    setLoading(true);
    setError(null);
    setHasFailureState(false);
    setClarification(null);
    let generationStatus = "started";
    logSignupQueryStep("query_generate_started", {
      editing_mode: analyticsContext.editingMode,
      has_attachments: analyticsContext.hasAttachments,
      selected_context: analyticsContext.selectedContext,
      target_kind: targetWidgetId ? "existing_widget" : "new_widget",
      widget_count: wRef.current.length,
    });

    try {
      const res = await apiStream("/generate", {
        prompt,
        messages,
        dashboardContext: buildDashboardContext(wRef.current, targetWidgetId, prompt),
        dashboardMemory: buildMemoryContext(memoryRef.current, prompt, targetWidgetId),
        widgetId: targetWidgetId,
      });
      generationStatus = "stream_open";
      logSignupQueryStep("query_generate_stream_opened", {
        status: res.status,
      });

      if (!res.body) {
        generationStatus = "no_response_body";
        logSignupQueryWarn("query_generate_no_response_body");
        setError("Generation failed — no response body");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          let evt;
          try { evt = JSON.parse(line.slice(6)); } catch { continue; }

          if (evt.type === "chunk") {
            continue;
          } else if (evt.type === "research_phase_started") {
            logSignupQueryStep("query_generate_research_started");
            setThinking(prev => appendThinkingLine(prev, "Checking sources..."));
          } else if (evt.type === "tool_started") {
            logSignupQueryStep("query_generate_tool_started", {
              tool_name: typeof evt.tool === "string" ? evt.tool : "unknown",
            });
            const status = getToolStatusMessage(evt.tool, evt.summary);
            if (status) {
              setThinking(prev => appendThinkingLine(prev, status));
            }
          } else if (evt.type === "tool_failed") {
            logSignupQueryWarn("query_generate_tool_failed", {
              tool_name: typeof evt.tool === "string" ? evt.tool : "unknown",
            });
            const status = getToolStatusMessage(evt.tool, evt.summary);
            setThinking(prev => appendThinkingLine(
              prev,
              status ? `${status}. Failed.` : "Source check failed.",
            ));
          } else if (evt.type === "artifact_ready") {
            setThinking(prev => appendThinkingLine(prev, "Building widget..."));
          } else if (evt.type === "suggestion") {
            setHasFailureState(true);
            setThinking(prev => appendThinkingLine(prev, evt.text));
          } else if (evt.type === "no_widget") {
            generationStatus = "no_widget";
            logSignupQueryWarn("query_generate_no_widget");
            setHasFailureState(true);
          } else if (evt.type === "error") {
            generationStatus = "model_error";
            logSignupQueryError(
              "query_generate_model_error",
              new Error(typeof evt.error === "string" ? evt.error : "Unknown generation error"),
            );
            setHasFailureState(true);
            setError(evt.error);
          } else if (evt.type === "ask_user") {
            generationStatus = "clarification_requested";
            const question = typeof evt.question === "string" ? evt.question : "Can you clarify your request?";
            const contextText = typeof evt.context === "string" ? evt.context : null;
            logSignupQueryStep("query_generate_clarification_requested", {
              editing_mode: analyticsContext.editingMode,
              selected_context: analyticsContext.selectedContext,
            });
            trackEvent("prompt_clarification_requested", {
              editing_mode: analyticsContext.editingMode,
              selected_context: analyticsContext.selectedContext,
            });
            setClarification({
              question,
              context: contextText,
              messageHistory: [
                ...(messages ?? [{ role: "user" as const, content: prompt }]),
                { role: "assistant", content: contextText ? `${question}\n\n${contextText}` : question },
              ],
              widgetId: targetWidgetId,
            });
            setThinking((prev) => {
              let next = appendThinkingLine(prev, `Clarification needed: ${question}`);
              if (contextText) {
                next = appendThinkingLine(next, `Why this matters: ${contextText}`);
              }
              return next;
            });
          } else if (evt.type === "result") {
            const data = evt;
            const wType = data.widgetType || data.type_ || "html";
            let activity: ActivitySummary | null = null;
            generationStatus = targetWidgetId ? "widget_edit" : "widget_create";
            logSignupQueryStep("query_generate_result_received", {
              action: targetWidgetId ? "edit" : "create",
              widget_type: typeof wType === "string" ? wType : "unknown",
            });

            if (targetWidgetId) {
              setWidgets(p => p.map(w => w.id === targetWidgetId ? {
                ...w,
                title: data.title || w.title,
                description: data.description || w.description,
                code: data.code || w.code,
                type: wType,
              } : w));
              activity = {
                id: `activity_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                prompt,
                action: "edit",
                targetWidgetId,
                resultSummary: `${data.title || "Widget"} updated as a ${wType} widget. ${data.description || ""}`.trim(),
                sourceIds: [],
                reusableConfigIds: [],
                createdAt: new Date().toISOString(),
              };
              setEditId(null);
              trackEvent("widget_edit", {
                widget_type: wType,
              });
              trackWorkspaceEngaged("widget_edit");
            } else {
              const r = ref.current?.getBoundingClientRect();
              const cp = pRef.current, cz = zRef.current;
              const cx = r ? (r.width / 2 - cp.x) / cz : 400;
              const cy = r ? (r.height / 2 - cp.y) / cz : 300;
              const pw = Math.min(Math.max(data.width || 4, 2), 5) * 100;
              const ph = Math.min(Math.max(data.height || 4, 2), 5) * 80;
              setWidgets(p => {
                const layout = findOpenWidgetPlacement(
                  p,
                  { x: cx, y: cy },
                  { w: pw, h: ph },
                );
                const next = [...p, {
                  id: uid(),
                  title: data.title || "Widget",
                  description: data.description || prompt,
                  code: data.code || "",
                  type: wType,
                  layout,
                }];
                // Auto-name dashboard based on first widget
                if (p.length === 0 && data.title && dashboardId) {
                  apiPatch(`/dashboards/${dashboardId}`, { name: data.title }).catch(() => {});
                }
                return next;
              });
              activity = {
                id: `activity_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                prompt,
                action: "create",
                targetWidgetId: null,
                resultSummary: `${data.title || "Widget"} created as a ${wType} widget. ${data.description || ""}`.trim(),
                sourceIds: [],
                reusableConfigIds: [],
                createdAt: new Date().toISOString(),
              };
              trackEvent("widget_create", {
                widget_type: wType,
                has_attachments: analyticsContext.hasAttachments,
              });
              trackWorkspaceEngaged("widget_create");
            }

            if (activity) {
              void recordActivity(activity);
            }
          }
        }
      }
    } catch (e) {
      generationStatus = "request_failed";
      logSignupQueryError("query_generate_failed", e);
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      logSignupQueryStep("query_generate_finished", {
        result_status: generationStatus,
      });
      setLoading(false);
      consumeIntroSearchIfNeeded();
    }
  }, [consumeIntroSearchIfNeeded, dashboardId, editId, recordActivity, selId]);

  const submit = useCallback(async (prompt: string, attachments: PromptAttachment[]) => {
    if (!ensureAiAccess()) {
      return;
    }

    setThinking("");
    if (attachments.length > 0) {
      setThinking(`Attached ${attachments.length} file${attachments.length === 1 ? "" : "s"}.\n`);
    }
    const analyticsContext: GenerationAnalyticsContext = {
      hasAttachments: attachments.length > 0,
      selectedContext: Boolean(selId),
      editingMode: editId ? "edit_widget" : "create",
    };
    logSignupQueryStep("query_submit_started", {
      has_attachments: analyticsContext.hasAttachments,
      attachment_count: attachments.length,
      selected_context: analyticsContext.selectedContext,
      editing_mode: analyticsContext.editingMode,
      widget_count: wRef.current.length,
    });
    trackEvent("prompt_submit", {
      has_attachments: attachments.length > 0,
      attachment_count: attachments.length,
      selected_context: analyticsContext.selectedContext,
      editing_mode: analyticsContext.editingMode,
    });
    trackWorkspaceEngaged("prompt_submit");
    const dashboardContext = buildDashboardContext(wRef.current, null, prompt);
    let resolution: ResolutionResult;

    try {
      logSignupQueryStep("query_resolve_started", {
        selected_context: Boolean(selId),
        widget_count: wRef.current.length,
      });
      const aiResolution = await apiPost<AiResolutionResponse>("/resolve-request", {
        prompt,
        dashboardContext,
        selectedId: selId,
      });
      logSignupQueryStep("query_resolve_completed", {
        action: aiResolution.action,
      });

      if (aiResolution.action === "create_new") {
        resolution = { action: "create_new" };
      } else if (aiResolution.action === "ask_click") {
        resolution = { action: "ask_click", reason: aiResolution.reason };
      } else {
        const target = wRef.current.find((widget) => widget.id === aiResolution.targetId);
        if (!target) {
          logSignupQueryWarn("query_resolve_missing_target_fallback", {
            action: aiResolution.action,
          });
          resolution = resolveDashboardRequest(wRef.current, prompt, selId);
        } else if (aiResolution.action === "edit_widget") {
          resolution = {
            action: "edit_widget",
            target: { id: target.id, kind: target.type === "text" ? "text_annotation" : "widget", confidence: 100 },
          };
        } else if (aiResolution.action === "edit_text") {
          resolution = {
            action: "edit_text",
            target: { id: target.id, kind: "text_annotation", confidence: 100 },
          };
        } else {
          resolution = {
            action: "edit_text_layout",
            target: { id: target.id, kind: "text_annotation", confidence: 100 },
          };
        }
      }
    } catch (error) {
      logSignupQueryError("query_resolve_failed_fallback", error);
      resolution = resolveDashboardRequest(wRef.current, prompt, selId);
    }
    logSignupQueryStep("query_resolution_selected", {
      action: resolution.action,
      target_kind: "target" in resolution ? resolution.target.kind : undefined,
    });

    if (resolution.action === "ask_click") {
      logSignupQueryWarn("query_resolution_ask_click");
      setError(resolution.reason);
      setHasFailureState(true);
      return;
    }

    if (resolution.action === "edit_text") {
      logSignupQueryStep("query_route_text_edit");
      await runTextEdit(resolution.target.id, prompt);
      return;
    }

    if (resolution.action === "edit_text_layout") {
      logSignupQueryStep("query_route_text_layout_edit");
      runTextLayoutEdit(resolution.target.id, prompt);
      return;
    }

    if (resolution.action === "edit_widget") {
      logSignupQueryStep("query_route_widget_edit");
      setEditId(resolution.target.id);
      setSelId(resolution.target.id);
      await runGeneration(
        prompt,
        attachments.length > 0
          ? [{ role: "user", content: buildUserMessage(prompt, attachments) }]
          : undefined,
        resolution.target.id,
        { ...analyticsContext, editingMode: "edit_widget", selectedContext: true },
      );
      return;
    }

    logSignupQueryStep("query_route_widget_create");
    await runGeneration(
      prompt,
      attachments.length > 0
        ? [{ role: "user", content: buildUserMessage(prompt, attachments) }]
        : undefined,
      null,
      analyticsContext,
    );
  }, [editId, ensureAiAccess, runGeneration, runTextEdit, runTextLayoutEdit, selId]);

  const submitClarification = useCallback((answer: string, attachments: PromptAttachment[]) => {
    if (!ensureAiAccess()) {
      return;
    }

    if (!clarification) return;
    logSignupQueryStep("query_clarification_submitted", {
      has_attachments: attachments.length > 0,
      attachment_count: attachments.length,
    });
    trackEvent("prompt_clarification_submit", {
      has_attachments: attachments.length > 0,
      attachment_count: attachments.length,
    });
    setThinking((prev) => {
      let next = appendThinkingLine(prev, `Your answer: ${answer}`);
      if (attachments.length > 0) {
        next = appendThinkingLine(
          next,
          `Attached ${attachments.length} file${attachments.length === 1 ? "" : "s"} for clarification.`,
        );
      }
      return next;
    });
    setEditId(clarification.widgetId);
    const resumedMessages = [
      ...clarification.messageHistory,
      { role: "user" as const, content: buildUserMessage(answer, attachments) },
    ];
    setClarification(null);
    void runGeneration(answer, resumedMessages, clarification.widgetId, {
      hasAttachments: attachments.length > 0,
      selectedContext: Boolean(clarification.widgetId),
      editingMode: "clarification",
    });
  }, [clarification, ensureAiAccess, runGeneration]);

  const saveWidgetForLater = useCallback(async (widgetId: string) => {
    if (savingWidgetId === widgetId) return;

    const widget = wRef.current.find((item) => item.id === widgetId);
    if (!widget) {
      setError("I couldn't find that widget anymore.");
      return;
    }

    setSavingWidgetId(widgetId);
    try {
      const currentState = readStoredWidgetState(widgetId, widgetState[widgetId]);
      const payload = {
        title: widget.title,
        description: widget.description,
        type: widget.type || "react",
        code: widget.code,
        html: widget.html || "",
        defaultSize: { w: widget.layout.w, h: widget.layout.h },
        defaultState: currentState,
        sourceDashboardId: dashboardId,
        sourceWidgetId: widget.id,
      };

      const existingId = widget.savedWidgetId || null;

      if (existingId) {
        await apiPatch(`/saved-widgets/${existingId}`, payload);
        setSavedWidgets((prev) => prev.map((item) => (
          item.id === existingId
            ? { ...item, ...payload }
            : item
        )));
      } else {
        const result = await apiPost<{ id: string }>("/saved-widgets", payload);
        const savedWidget: SavedWidget = {
          id: result.id,
          ...payload,
        };
        setSavedWidgets((prev) => [savedWidget, ...prev]);
        setWidgets((prev) => prev.map((item) => (
          item.id === widgetId
            ? { ...item, savedWidgetId: result.id }
            : item
        )));
      }
      trackEvent("widget_template_save", {
        widget_type: widget.type || "react",
        was_already_saved: Boolean(existingId),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save widget");
    } finally {
      setSavingWidgetId(null);
    }
  }, [dashboardId, savingWidgetId, widgetState]);

  const insertSavedWidget = useCallback((savedWidget: SavedWidget) => {
    const r = ref.current?.getBoundingClientRect();
    const cp = pRef.current;
    const cz = zRef.current;
    const width = savedWidget.defaultSize?.w ?? 400;
    const height = savedWidget.defaultSize?.h ?? 320;
    const cx = r ? (r.width / 2 - cp.x) / cz : 400;
    const cy = r ? (r.height / 2 - cp.y) / cz : 300;
    const id = uid();

    setWidgets((prev) => {
      const layout = findOpenWidgetPlacement(prev, { x: cx, y: cy }, { w: width, h: height });
      return [
        ...prev,
        {
          id,
          title: savedWidget.title,
          description: savedWidget.description,
          code: savedWidget.code,
          html: savedWidget.html,
          type: savedWidget.type || "react",
          layout,
          savedWidgetId: savedWidget.id,
        },
      ];
    });

    setWidgetState((prev) => ({
      ...prev,
      [id]: { ...(savedWidget.defaultState || {}) },
    }));
    setSelId(id);
    setSavedWidgetsOpen(false);
    trackEvent("widget_template_insert", {
      widget_type: savedWidget.type || "react",
    });
    trackWorkspaceEngaged("template_insert");
  }, []);

  const deleteSavedWidget = useCallback(async (savedWidgetId: string) => {
    setDeletingSavedWidgetId(savedWidgetId);
    try {
      await apiDelete(`/saved-widgets/${savedWidgetId}`);
      setSavedWidgets((prev) => prev.filter((item) => item.id !== savedWidgetId));
      setWidgets((prev) => prev.map((item) => (
        item.savedWidgetId === savedWidgetId
          ? { ...item, savedWidgetId: null }
          : item
      )));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete saved widget");
    } finally {
      setDeletingSavedWidgetId(null);
    }
  }, []);

  // Don't render until client-side hydration is complete
  if (!mounted) return <div className="canvas" />;

  const cursor = inkTool === "pen"
    ? "crosshair"
    : space || ix.current.t === "pan"
    ? (ix.current.t === "pan" ? "grabbing" : "grab")
    : ix.current.t === "drag" ? "grabbing"
    : ix.current.t === "resize" ? "se-resize"
    : "default";

  const selectedElement = widgets.find((widget) => widget.id === selId) || null;
  const selectedElementLabel = selectedElement
    ? selectedElement.type === "text"
      ? "Selected text annotation"
      : `Selected ${selectedElement.title}`
    : null;
  return (
    <div
      ref={ref}
      className="canvas"
      style={{ cursor }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {/* Dot grid */}
      <div
        className="canvas-dots"
        style={{
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          backgroundSize: `${GRID * zoom}px ${GRID * zoom}px`,
        }}
      />

      {/* Interaction shield */}
      <div className={`canvas-shield ${acting ? "canvas-shield-on" : ""}`} />

      {/* World */}
      <div
        className="canvas-world"
        style={{ transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
      >
        {widgets.map(w => (
          <div
            key={w.id}
            data-wid={w.id}
            className={`w-wrap ${w.type === "text" ? "w-wrap-text" : ""} ${!readOnly && selId === w.id ? "w-wrap-selected" : ""} ${!readOnly && dragId === w.id ? "w-wrap-dragging" : ""}`}
            style={{ left: w.layout.x, top: w.layout.y, width: w.layout.w, height: w.layout.h }}
            onClick={readOnly ? undefined : (e => { e.stopPropagation(); setSelId(w.id); })}
          >
            <Widget
              widget={w}
              isSelected={!readOnly && selId === w.id}
              onEdit={readOnly ? noop : edit}
              onDelete={readOnly ? noop : del}
              onSaveTemplate={readOnly ? undefined : saveWidgetForLater}
              onTextChange={readOnly ? undefined : updateTextWidget}
              onRuntimeError={readOnly ? undefined : autoFix}
              isFixing={!readOnly && fixingWidgets.has(w.id)}
              dashboardId={readOnly ? undefined : dashboardId}
              serverWidgetState={widgetState}
              shouldAutoFocusText={!readOnly && textFocusId === w.id}
              onTextAutoFocusDone={readOnly ? undefined : handleTextAutoFocusDone}
              readOnly={readOnly}
              widgetProxyBaseUrl={widgetProxyBaseUrl}
              widgetStorageNamespace={widgetStorageNamespace}
            />
            {!readOnly ? (
              <div className="w-resize" data-resize={w.id}>
                <svg width="8" height="8" viewBox="0 0 8 8">
                  <path d="M7 1L1 7M7 4L4 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </div>
            ) : null}
          </div>
        ))}

        {/* Alignment guides */}
        {guides.map((g, i) => (
          <div key={i} className={`guide ${g.axis === "h" ? "guide-h" : "guide-v"}`} style={g.axis === "h" ? { top: g.pos } : { left: g.pos }} />
        ))}
      </div>

      <svg className="canvas-ink-layer">
        {canvasInk.map((stroke) => {
          const screenPoints = stroke.points.map((point) => ({
            x: pan.x + point.x * zoom,
            y: pan.y + point.y * zoom,
          }));
          const strokeWidth = Math.max(stroke.width * zoom, 1.2);

          if (screenPoints.length === 1) {
            return (
              <circle
                key={stroke.id}
                cx={screenPoints[0].x}
                cy={screenPoints[0].y}
                r={strokeWidth / 2}
                fill={stroke.color}
                opacity={0.92}
              />
            );
          }

          return (
            <polyline
              key={stroke.id}
              points={screenPoints.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke={stroke.color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.92}
            />
          );
        })}
      </svg>

      {/* Empty state */}
      {!widgets.length && !canvasInk.length && !loading && (
        <div className="empty" data-tour-target="workspace-canvas">
          <div className="empty-glow" />
          <div className="empty-title">{readOnly ? "Shared dashboard is empty" : "Start with a prompt"}</div>
          {readOnly ? (
            <div className="empty-sub">This shared dashboard does not contain any widgets yet.</div>
          ) : (
            <>
              <div className="empty-sub">
                {subscriptionLoading
                  ? "Checking your plan access..."
                  : hasAiAccess
                  ? introSearchAvailable
                    ? "Your first AI search is included."
                    : "Ask for a table, chart,"
                  : aiAccessMessage}
                <br />
                {subscriptionLoading
                  ? "This usually takes a moment."
                  : hasAiAccess
                  ? introSearchAvailable
                    ? "Try a project tracker, summary, or monitor."
                    : "summary, tracker, or monitor."
                  : "Open billing to unlock the prompt bar."}
              </div>
              <div className="empty-keys">
                <span className="key">⌘K</span>
                <span style={{ color: "var(--white-muted)", fontSize: 12 }}>to create</span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Zoom controls */}
      <div className="zoom-controls" onPointerDown={e => e.stopPropagation()}>
        <button
          className="zoom-btn"
          onClick={() => {
            const r = ref.current?.getBoundingClientRect();
            if (!r) return;
            const cx = r.width / 2, cy = r.height / 2;
            setZoom(prev => {
              const next = Math.min(MAX_Z, prev * 1.25);
              const ratio = next / prev;
              setPan(p => ({ x: cx - ratio * (cx - p.x), y: cy - ratio * (cy - p.y) }));
              return next;
            });
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
        <button
          className="zoom-level"
          onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
          title="Reset view"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          className="zoom-btn"
          onClick={() => {
            const r = ref.current?.getBoundingClientRect();
            if (!r) return;
            const cx = r.width / 2, cy = r.height / 2;
            setZoom(prev => {
              const next = Math.max(MIN_Z, prev * 0.8);
              const ratio = next / prev;
              setPan(p => ({ x: cx - ratio * (cx - p.x), y: cy - ratio * (cy - p.y) }));
              return next;
            });
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </div>

      {(!readOnly || topRightControls) ? (
        <div
          ref={readOnly ? undefined : inkControlsRef}
          className={`ink-controls ${readOnly ? "ink-controls-readonly" : ""}`}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {topRightControls}
          {!readOnly ? (
            <>
              <button
                type="button"
                className={`ink-toggle canvas-tools-trigger ${toolbarOpen ? "ink-toggle-open" : ""} ${inkTool === "pen" ? "ink-toggle-active" : ""}`}
                onClick={() => setToolbarOpen((open) => !open)}
                aria-label={toolbarOpen ? "Collapse canvas tools" : "Expand canvas tools"}
                aria-expanded={toolbarOpen}
                aria-controls="canvas-tools-panel"
              >
                <span className="ink-toggle-copy">
                  <span className="ink-toggle-value">Tools</span>
                </span>
                <span className="ink-toggle-chevron" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </span>
              </button>

              <div
                id="canvas-tools-panel"
                className={`ink-panel ${toolbarOpen ? "ink-panel-open" : ""}`}
                aria-hidden={!toolbarOpen}
              >
                <button
                  type="button"
                  className={`ink-tool-item ${inkTool === "select" ? "ink-tool-item-active" : ""}`}
                  onClick={() => {
                    endInkStroke();
                    if (inkTool !== "select") {
                      trackEvent("canvas_tool_change", {
                        tool_name: "select",
                        previous_tool_name: inkTool,
                      });
                    }
                    setInkTool("select");
                  }}
                  aria-label="Selection mode"
                >
                  <span className="ink-tool-copy">
                    <span className="ink-tool-label">Select</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`ink-tool-item ${inkTool === "pen" ? "ink-tool-item-active" : ""}`}
                  onClick={() => {
                    if (inkTool !== "pen") {
                      trackEvent("canvas_tool_change", {
                        tool_name: "pen",
                        previous_tool_name: inkTool,
                      });
                    }
                    setInkTool("pen");
                    setSelId(null);
                    setEditId(null);
                    blurActiveEditor();
                  }}
                  aria-label="Pen mode"
                >
                  <span className="ink-tool-copy">
                    <span className="ink-tool-label">Pen</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="ink-tool-item"
                  onClick={() => {
                    endInkStroke();
                    setInkTool("select");
                    createTextWidget();
                    setToolbarOpen(false);
                  }}
                  aria-label="Text annotation"
                >
                  <span className="ink-tool-copy">
                    <span className="ink-tool-label">Text</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="ink-tool-item"
                  onClick={() => {
                    endInkStroke();
                    setInkTool("select");
                    setSavedWidgetsOpen(true);
                    setToolbarOpen(false);
                    trackEvent("saved_widgets_open", {
                      saved_widget_count: savedWidgets.length,
                    });
                  }}
                  aria-label="Saved widgets"
                >
                  <span className="ink-tool-copy">
                    <span className="ink-tool-label">Saved</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="ink-tool-item"
                  onClick={() => {
                    endInkStroke();
                    if (canvasInk.length > 0) {
                      trackEvent("canvas_drawing_clear", {
                        stroke_count: canvasInk.length,
                      });
                    }
                    setCanvasInk([]);
                  }}
                  aria-label="Clear drawing"
                  disabled={canvasInk.length === 0}
                >
                  <span className="ink-tool-copy">
                    <span className="ink-tool-label">Clear</span>
                  </span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {!readOnly && savedWidgetsOpen && (
        <div className="saved-widgets-modal" onPointerDown={(e) => e.stopPropagation()}>
          <div className="saved-widgets-backdrop" onClick={() => setSavedWidgetsOpen(false)} />
          <div className="saved-widgets-panel">
            <div className="saved-widgets-header">
              <div>
                <div className="saved-widgets-title">Saved widgets</div>
                <div className="saved-widgets-subtitle">Reuse any saved widget in this dashboard.</div>
              </div>
              <button className="saved-widgets-close" onClick={() => setSavedWidgetsOpen(false)} aria-label="Close saved widgets">
                &times;
              </button>
            </div>

            {savedWidgetsLoading ? (
              <div className="saved-widgets-empty">Loading saved widgets...</div>
            ) : savedWidgets.length === 0 ? (
              <div className="saved-widgets-empty">Save a widget from its toolbar and it will appear here.</div>
            ) : (
              <div className="saved-widgets-list">
                {savedWidgets.map((item) => (
                  <div key={item.id} className="saved-widgets-item">
                    <div className="saved-widgets-item-copy">
                      <div className="saved-widgets-item-title">{item.title}</div>
                      <div className="saved-widgets-item-desc">{item.description || "No description provided."}</div>
                    </div>
                    <div className="saved-widgets-item-actions">
                      <button className="saved-widgets-action saved-widgets-action-primary" onClick={() => insertSavedWidget(item)}>
                        Use
                      </button>
                      <button
                        className="saved-widgets-action"
                        onClick={() => deleteSavedWidget(item.id)}
                        disabled={deletingSavedWidgetId === item.id}
                      >
                        {deletingSavedWidgetId === item.id ? "Deleting..." : "Delete"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Error toast */}
      {error && (
        <div className="error-toast">
          <span>{error}</span>
          <button onClick={() => setError(null)}>&times;</button>
        </div>
      )}

      {/* Command bar */}
      {!readOnly && !hidePromptBar ? (
        <PromptBar
          onSubmit={submit}
          onClarificationSubmit={submitClarification}
          isLoading={loading}
          isAwaitingClarification={Boolean(clarification)}
          hasFailureState={hasFailureState}
          thinking={thinking}
          editingWidgetId={editId}
          editingWidgetTitle={editId ? `Editing ${widgets.find((widget) => widget.id === editId)?.title || "widget"}` : null}
          onCancelEdit={() => setEditId(null)}
          selectedElementLabel={selectedElementLabel}
          onClearSelection={() => { setEditId(null); setSelId(null); }}
          clarificationQuestion={clarification?.question ?? null}
          aiAccessEnabled={hasAiAccess}
          aiAccessLoading={subscriptionLoading}
          aiAccessMessage={subscriptionLoading ? null : aiAccessMessage}
          hasUsedTrial={subscription?.hasUsedTrial ?? false}
          introSearchAvailable={introSearchAvailable}
        />
      ) : null}
      {showWorkspaceOnboarding ? (
        <WorkspaceOnboarding
          introSearchAvailable={introSearchAvailable}
          onDone={closeWorkspaceOnboarding}
        />
      ) : null}
    </div>
  );
}
