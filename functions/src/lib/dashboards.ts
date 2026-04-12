import { randomBytes } from "node:crypto";

export const EMPTY_DASHBOARD_MEMORY = {
  version: 1,
  goal: null,
  entities: [],
  sources: [],
  reusableConfigs: [],
  preferences: [],
  constraints: [],
  decisions: [],
  glossary: [],
  openQuestions: [],
  recentActivity: [],
};

export type PreviewWidget = {
  id: string;
  title: string;
  description: string;
  type: "react" | "html" | "text";
  layout: { x: number; y: number; w: number; h: number };
};

export type DashboardShareState = {
  enabled: boolean;
  token: string | null;
};

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function generateDashboardShareToken() {
  return randomBytes(24).toString("base64url");
}

export function normalizeDashboardShare(input: unknown): DashboardShareState {
  if (!input || typeof input !== "object") {
    return { enabled: false, token: null };
  }

  const candidate = input as Record<string, unknown>;
  const token =
    typeof candidate.token === "string" && VALID_ID_PATTERN.test(candidate.token)
      ? candidate.token
      : null;

  return {
    enabled: candidate.enabled === true && token !== null,
    token,
  };
}

export function normalizeCanvasInk(input: unknown) {
  if (!Array.isArray(input)) return [];

  return input
    .map((stroke) => {
      if (!stroke || typeof stroke !== "object") return null;

      const candidate = stroke as Record<string, unknown>;
      const points = Array.isArray(candidate.points)
        ? candidate.points
            .map((point) => {
              if (!point || typeof point !== "object") return null;
              const rawPoint = point as Record<string, unknown>;
              const x = typeof rawPoint.x === "number" ? rawPoint.x : null;
              const y = typeof rawPoint.y === "number" ? rawPoint.y : null;
              if (x === null || y === null) return null;
              return { x, y };
            })
            .filter((point): point is { x: number; y: number } => point !== null)
        : [];

      if (points.length === 0) return null;

      return {
        id:
          typeof candidate.id === "string"
            ? candidate.id
            : `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        color: typeof candidate.color === "string" ? candidate.color : "#E1CA96",
        width:
          typeof candidate.width === "number" && Number.isFinite(candidate.width)
            ? candidate.width
            : 2.5,
        points: points.slice(0, 4000),
      };
    })
    .filter(
      (
        stroke,
      ): stroke is {
        id: string;
        color: string;
        width: number;
        points: Array<{ x: number; y: number }>;
      } => stroke !== null,
    )
    .slice(0, 500);
}

export function normalizeDashboardMemory(input: unknown) {
  if (!input || typeof input !== "object") {
    return { ...EMPTY_DASHBOARD_MEMORY };
  }

  const candidate = input as Record<string, unknown>;
  return {
    version: 1,
    goal: typeof candidate.goal === "string" ? candidate.goal : null,
    entities: Array.isArray(candidate.entities)
      ? candidate.entities.filter((item): item is string => typeof item === "string")
      : [],
    sources: Array.isArray(candidate.sources)
      ? candidate.sources.filter((item) => !!item && typeof item === "object")
      : [],
    reusableConfigs: Array.isArray(candidate.reusableConfigs)
      ? candidate.reusableConfigs.filter((item) => !!item && typeof item === "object")
      : [],
    preferences: Array.isArray(candidate.preferences)
      ? candidate.preferences.filter((item): item is string => typeof item === "string")
      : [],
    constraints: Array.isArray(candidate.constraints)
      ? candidate.constraints.filter((item): item is string => typeof item === "string")
      : [],
    decisions: Array.isArray(candidate.decisions)
      ? candidate.decisions.filter((item): item is string => typeof item === "string")
      : [],
    glossary: Array.isArray(candidate.glossary)
      ? candidate.glossary.filter((item) => !!item && typeof item === "object")
      : [],
    openQuestions: Array.isArray(candidate.openQuestions)
      ? candidate.openQuestions.filter((item): item is string => typeof item === "string")
      : [],
    recentActivity: Array.isArray(candidate.recentActivity)
      ? candidate.recentActivity
          .filter((item) => !!item && typeof item === "object")
          .slice(0, 12)
      : [],
  };
}

export function normalizePreviewWidgets(input: unknown): PreviewWidget[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      if (!item || typeof item !== "object") return null;

      const candidate = item as Record<string, unknown>;
      const layoutCandidate =
        candidate.layout && typeof candidate.layout === "object"
          ? (candidate.layout as Record<string, unknown>)
          : null;

      if (!layoutCandidate) return null;

      const x = typeof layoutCandidate.x === "number" ? layoutCandidate.x : null;
      const y = typeof layoutCandidate.y === "number" ? layoutCandidate.y : null;
      const w = typeof layoutCandidate.w === "number" ? layoutCandidate.w : null;
      const h = typeof layoutCandidate.h === "number" ? layoutCandidate.h : null;

      if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) {
        return null;
      }

      const type =
        candidate.type === "html" || candidate.type === "text" || candidate.type === "react"
          ? candidate.type
          : "react";

      return {
        id:
          typeof candidate.id === "string"
            ? candidate.id
            : `preview_${x}_${y}_${w}_${h}`,
        title:
          typeof candidate.title === "string" && candidate.title.trim()
            ? candidate.title.trim()
            : "Untitled widget",
        description:
          typeof candidate.description === "string" ? candidate.description.trim() : "",
        type,
        layout: { x, y, w, h },
      };
    })
    .filter((item): item is PreviewWidget => item !== null)
    .sort((a, b) => {
      if (a.layout.y !== b.layout.y) return a.layout.y - b.layout.y;
      if (a.layout.x !== b.layout.x) return a.layout.x - b.layout.x;
      return b.layout.w * b.layout.h - a.layout.w * a.layout.h;
    })
    .slice(0, 12);
}
