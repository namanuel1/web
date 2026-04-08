"use client";

import type { AnalyticsEventName, AnalyticsEventParams, AnalyticsPrimitive, AnalyticsUserProperties, PageType } from "./types";
import {
  getAppEnv,
  sanitizeEventParams,
  sanitizePageLocation,
  sanitizePagePath,
  sanitizeUserProperties,
} from "./events";

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
const CHECKOUT_ORIGIN_STORAGE_KEY = "analytics.checkout.origin";
const WORKSPACE_ENGAGED_SESSION_PREFIX = "analytics.workspace.session.";
const WORKSPACE_ENGAGED_DAY_PREFIX = "analytics.workspace.day.";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function isEnabled(): boolean {
  return isBrowser() && Boolean(GA_MEASUREMENT_ID);
}

function ensureAnalyticsStub(): void {
  if (!isEnabled()) return;

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = (...args: unknown[]) => {
      window.dataLayer.push(args);
    };
  }
}

function dispatch(...args: unknown[]): void {
  if (!isEnabled()) return;
  ensureAnalyticsStub();
  window.gtag?.(...args);
}

function sanitizeUserId(userId: string): string | undefined {
  const trimmed = userId.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (/@/.test(trimmed) || /\s/.test(trimmed)) return undefined;
  return trimmed;
}

function setUserProperties(props: AnalyticsUserProperties): void {
  const sanitized = sanitizeUserProperties(props);
  if (Object.keys(sanitized).length === 0) return;
  dispatch("set", "user_properties", sanitized);
}

export function rememberCheckoutOrigin(origin: string): void {
  if (!isBrowser()) return;
  window.sessionStorage.setItem(CHECKOUT_ORIGIN_STORAGE_KEY, origin);
}

export function peekCheckoutOrigin(): string | undefined {
  if (!isBrowser()) return undefined;
  return window.sessionStorage.getItem(CHECKOUT_ORIGIN_STORAGE_KEY) || undefined;
}

export function clearCheckoutOrigin(): void {
  if (!isBrowser()) return;
  window.sessionStorage.removeItem(CHECKOUT_ORIGIN_STORAGE_KEY);
}

export function trackPageView({
  page_type,
  page_path,
  page_location,
  page_title,
  logged_in,
  app_env = getAppEnv(),
}: {
  page_type: PageType;
  page_path: string;
  page_location: string;
  page_title?: string;
  logged_in: boolean;
  app_env?: string;
}): void {
  const sanitizedLocation = sanitizePageLocation(page_location);
  const sanitizedPath = page_path.slice(0, 160);
  const sanitizedTitle = page_title?.trim().slice(0, 120);

  dispatch("event", "page_view", {
    page_type,
    page_path: sanitizedPath,
    page_location: sanitizedLocation,
    page_title: sanitizedTitle,
    logged_in,
    app_env,
  });
}

export function trackEvent(
  eventName: AnalyticsEventName,
  params: AnalyticsEventParams = {},
): void {
  const sanitized = sanitizeEventParams(eventName, {
    ...params,
    app_env: getAppEnv(),
  });

  if (Object.keys(sanitized).length === 0) {
    dispatch("event", eventName);
    return;
  }

  dispatch("event", eventName, sanitized);
}

export function identifyUser(userId: string, props: AnalyticsUserProperties = {}): void {
  const sanitizedUserId = sanitizeUserId(userId);
  if (!sanitizedUserId) return;

  dispatch("set", "user_id", sanitizedUserId);
  setUserProperties(props);
}

export function updateUserProperties(props: AnalyticsUserProperties): void {
  setUserProperties(props);
}

export function clearUser(): void {
  dispatch("set", "user_id", undefined);
  dispatch("set", "user_properties", {});
}

function markOncePerSession(storageKey: string): boolean {
  if (!isBrowser()) return true;
  if (window.sessionStorage.getItem(storageKey)) return false;
  window.sessionStorage.setItem(storageKey, "1");
  return true;
}

function markOncePerDay(storageKey: string): boolean {
  if (!isBrowser()) return true;
  if (window.localStorage.getItem(storageKey)) return false;
  window.localStorage.setItem(storageKey, "1");
  return true;
}

export function trackWorkspaceEngaged(engagementType: string): void {
  const dayKey = new Date().toISOString().slice(0, 10);
  const sessionStorageKey = `${WORKSPACE_ENGAGED_SESSION_PREFIX}${engagementType}`;
  const dayStorageKey = `${WORKSPACE_ENGAGED_DAY_PREFIX}${dayKey}`;

  const shouldTrackSession = markOncePerSession(sessionStorageKey);
  const shouldTrackDay = markOncePerDay(dayStorageKey);

  if (!shouldTrackSession && !shouldTrackDay) {
    return;
  }

  trackEvent("workspace_engaged", { engagement_type: engagementType });
}

export function buildPagePath(pathname: string, searchParams?: URLSearchParams): string {
  return sanitizePagePath(pathname, searchParams);
}

export function buildPageLocation(pathname: string, searchParams?: URLSearchParams): string | undefined {
  if (!isBrowser()) return undefined;
  const query = searchParams?.toString();
  const raw = `${window.location.origin}${pathname}${query ? `?${query}` : ""}`;
  return sanitizePageLocation(raw);
}

export function getCheckoutSuccessDedupeKey(sessionId?: string | null): string {
  return `analytics.checkout.success.${sessionId || "generic"}`;
}

export function getCheckoutCancelDedupeKey(): string {
  return "analytics.checkout.cancelled";
}

export function trackOnce(storageKey: string, callback: () => void): void {
  if (!isBrowser()) {
    callback();
    return;
  }

  if (window.sessionStorage.getItem(storageKey)) return;
  window.sessionStorage.setItem(storageKey, "1");
  callback();
}

export function safeNumber(value: number): AnalyticsPrimitive | undefined {
  return Number.isFinite(value) ? value : undefined;
}
