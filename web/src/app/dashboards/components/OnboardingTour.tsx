"use client";

import { ArrowRight, Check, Plus, Search, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";

export const OPEN_PROMPT_EVENT = "modelitt:open-prompt";

type OnboardingScope = "dashboard-list" | "workspace";
type Placement = "top" | "bottom" | "bottom-right";

type TargetRect = {
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
  centerX: number;
};

type Viewport = {
  width: number;
  height: number;
};

type CoachmarkProps = {
  selectors: string[];
  placement: Placement;
  eyebrow: string;
  title: string;
  copy: string;
  stepLabel?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  onPrimary?: () => void;
  onSecondary?: () => void;
  onClose: () => void;
  primaryIcon?: "arrow" | "check" | "plus" | "search";
  hideClose?: boolean;
};

type BubbleStyle = CSSProperties & {
  "--tour-arrow-left"?: string;
};

const SPOTLIGHT_PADDING = 10;
const BUBBLE_GAP = 18;
const BUBBLE_ESTIMATED_HEIGHT = 214;

export function onboardingStorageKey(scope: OnboardingScope, userId: string) {
  return `modelitt:onboarding:${scope}:${userId}`;
}

export function hasSeenOnboarding(scope: OnboardingScope, userId: string): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(onboardingStorageKey(scope, userId)) === "done";
}

export function markOnboardingSeen(scope: OnboardingScope, userId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(onboardingStorageKey(scope, userId), "done");
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function findTarget(selectors: string[]): HTMLElement | null {
  if (typeof document === "undefined") return null;

  for (const selector of selectors) {
    const target = document.querySelector(selector);
    if (target instanceof HTMLElement) {
      return target;
    }
  }

  return null;
}

function readRect(selectors: string[]): TargetRect | null {
  const target = findTarget(selectors);
  if (!target) return null;

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  return {
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    centerX: rect.left + rect.width / 2,
  };
}

function useViewport(): Viewport {
  const [viewport, setViewport] = useState<Viewport>({ width: 1024, height: 768 });

  useEffect(() => {
    const update = () => {
      const visualViewport = window.visualViewport;
      setViewport({
        width: visualViewport?.width ?? window.innerWidth,
        height: visualViewport?.height ?? window.innerHeight,
      });
    };

    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);

  return viewport;
}

function useTargetRect(selectors: string[], active: boolean) {
  const selectorKey = selectors.join("\n");
  const [rect, setRect] = useState<TargetRect | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }

    const selectorList = selectorKey.split("\n").filter(Boolean);
    let frameId = 0;
    let stopped = false;

    const update = () => {
      if (stopped) return;
      setRect(readRect(selectorList));
    };

    const requestUpdate = () => {
      window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(update);
    };

    update();
    const intervalId = window.setInterval(update, 160);
    window.addEventListener("resize", requestUpdate);
    window.addEventListener("scroll", requestUpdate, true);

    let observer: ResizeObserver | null = null;
    if ("ResizeObserver" in window) {
      observer = new ResizeObserver(requestUpdate);
      const target = findTarget(selectorList);
      if (target) observer.observe(target);
      observer.observe(document.body);
    }

    return () => {
      stopped = true;
      window.cancelAnimationFrame(frameId);
      window.clearInterval(intervalId);
      window.removeEventListener("resize", requestUpdate);
      window.removeEventListener("scroll", requestUpdate, true);
      observer?.disconnect();
    };
  }, [active, selectorKey]);

  return rect;
}

function getSpotlightStyle(rect: TargetRect): CSSProperties {
  return {
    top: rect.top - SPOTLIGHT_PADDING,
    left: rect.left - SPOTLIGHT_PADDING,
    width: rect.width + SPOTLIGHT_PADDING * 2,
    height: rect.height + SPOTLIGHT_PADDING * 2,
  };
}

function getBubbleGeometry(
  rect: TargetRect | null,
  requestedPlacement: Placement,
  viewport: Viewport,
): { style: BubbleStyle; placement: Placement } {
  if (!rect) {
    return {
      placement: requestedPlacement,
      style: {
        left: "50%",
        top: "50%",
        transform: "translate(-50%, -50%)",
      },
    };
  }

  if (requestedPlacement === "bottom-right") {
    return {
      placement: requestedPlacement,
      style: {
        width: Math.min(340, Math.max(280, viewport.width - 24)),
        right: 24,
        top: "58%",
        transform: "translateY(-50%)",
      },
    };
  }

  const spaceAbove = rect.top - BUBBLE_GAP;
  const spaceBelow = viewport.height - rect.bottom - BUBBLE_GAP;
  const placement = requestedPlacement === "top"
    ? spaceAbove >= BUBBLE_ESTIMATED_HEIGHT || spaceAbove >= spaceBelow ? "top" : "bottom"
    : spaceBelow >= BUBBLE_ESTIMATED_HEIGHT || spaceBelow >= spaceAbove ? "bottom" : "top";
  const width = Math.min(360, Math.max(280, viewport.width - 24));
  const left = clamp(rect.centerX - width / 2, 12, Math.max(12, viewport.width - width - 12));
  const arrowLeft = clamp(rect.centerX - left, 24, width - 24);
  const style: BubbleStyle = {
    width,
    left,
    "--tour-arrow-left": `${arrowLeft}px`,
  };

  if (placement === "top") {
    style.bottom = Math.max(12, viewport.height - rect.top + BUBBLE_GAP);
  } else {
    style.top = Math.min(rect.bottom + BUBBLE_GAP, Math.max(12, viewport.height - BUBBLE_ESTIMATED_HEIGHT));
  }

  return { style, placement };
}

function PrimaryIcon({ icon }: { icon?: CoachmarkProps["primaryIcon"] }) {
  if (icon === "check") return <Check size={14} strokeWidth={2.4} />;
  if (icon === "plus") return <Plus size={14} strokeWidth={2.4} />;
  if (icon === "search") return <Search size={14} strokeWidth={2.4} />;
  return <ArrowRight size={14} strokeWidth={2.4} />;
}

function Coachmark({
  selectors,
  placement,
  eyebrow,
  title,
  copy,
  stepLabel,
  primaryLabel,
  secondaryLabel,
  onPrimary,
  onSecondary,
  onClose,
  primaryIcon,
  hideClose = false,
}: CoachmarkProps) {
  const viewport = useViewport();
  const rect = useTargetRect(selectors, true);
  const spotlightStyle = rect ? getSpotlightStyle(rect) : undefined;
  const bubbleGeometry = getBubbleGeometry(rect, placement, viewport);

  const tour = (
    <div className="onboarding-tour-root" aria-live="polite">
      {rect ? (
        <div className="onboarding-tour-spotlight" style={spotlightStyle} aria-hidden="true" />
      ) : null}
      <section
        className="onboarding-tour-bubble"
        data-placement={bubbleGeometry.placement}
        style={bubbleGeometry.style}
      >
        {!hideClose ? (
          <button
            type="button"
            className="onboarding-tour-close"
            onClick={onClose}
            aria-label="Close onboarding"
          >
            <X size={14} strokeWidth={2.2} />
          </button>
        ) : null}
        <div className="onboarding-tour-eyebrow">
          <Sparkles size={13} strokeWidth={2} />
          {eyebrow}
        </div>
        <h2>{title}</h2>
        <p>{copy}</p>
        {primaryLabel && onPrimary ? (
          <div className="onboarding-tour-actions">
            <button type="button" className="onboarding-tour-primary" onClick={onPrimary}>
              <PrimaryIcon icon={primaryIcon} />
              {primaryLabel}
            </button>
            {secondaryLabel && onSecondary ? (
              <button type="button" className="onboarding-tour-secondary" onClick={onSecondary}>
                {secondaryLabel}
              </button>
            ) : null}
          </div>
        ) : null}
        {!primaryLabel && secondaryLabel && onSecondary ? (
          <div className="onboarding-tour-actions">
            <button type="button" className="onboarding-tour-secondary" onClick={onSecondary}>
              {secondaryLabel}
            </button>
          </div>
        ) : null}
        {stepLabel ? <div className="onboarding-tour-step">{stepLabel}</div> : null}
      </section>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(tour, document.body);
}

type DashboardListOnboardingProps = {
  onSkip: () => void;
};

export function DashboardListOnboarding({
  onSkip,
}: DashboardListOnboardingProps) {
  const selectors = useMemo(() => ['[data-tour-target="dashboard-create"]'], []);

  useEffect(() => {
    const target = findTarget(selectors);
    target?.focus({ preventScroll: true });
  }, [selectors]);

  return (
    <Coachmark
      selectors={selectors}
      placement="bottom"
      eyebrow="Start here"
      title="Create your first dashboard."
      copy="Use the highlighted New button. The guide will continue after the dashboard opens."
      stepLabel="Step 1 of 3"
      onClose={onSkip}
      hideClose
    />
  );
}

type WorkspaceOnboardingProps = {
  introSearchAvailable: boolean;
  onDone: () => void;
};

export function WorkspaceOnboarding({
  introSearchAvailable,
  onDone,
}: WorkspaceOnboardingProps) {
  const [step, setStep] = useState<"canvas" | "prompt">("canvas");
  const canvasSelectors = useMemo(() => ['[data-tour-target="workspace-canvas"]'], []);
  const promptSelectors = useMemo(
    () => [
      '[data-tour-target="prompt-input"]',
      '[data-tour-target="prompt-bar"]',
      '[data-tour-target="prompt-trigger"]',
    ],
    [],
  );

  const openPrompt = useCallback(() => {
    window.dispatchEvent(new Event(OPEN_PROMPT_EVENT));

    const focusPromptInput = () => {
      const input = findTarget(['[data-tour-target="prompt-input"]']);
      if (input instanceof HTMLInputElement) {
        input.focus({ preventScroll: true });
      }
    };

    window.requestAnimationFrame(focusPromptInput);
    window.setTimeout(focusPromptInput, 180);
  }, []);

  useEffect(() => {
    if (step !== "prompt") return;

    openPrompt();
    let doneTimer = 0;
    let retryTimer = 0;
    let input: HTMLInputElement | null = null;

    const finishAfterTyping = () => {
      if (!input?.value.trim()) return;
      window.clearTimeout(doneTimer);
      doneTimer = window.setTimeout(onDone, 520);
    };

    const bindInput = () => {
      const nextInput = findTarget(['[data-tour-target="prompt-input"]']);
      if (nextInput instanceof HTMLInputElement) {
        input = nextInput;
        input.focus({ preventScroll: true });
        input.addEventListener("input", finishAfterTyping);
        return;
      }
      retryTimer = window.setTimeout(bindInput, 120);
    };

    bindInput();
    return () => {
      window.clearTimeout(doneTimer);
      window.clearTimeout(retryTimer);
      input?.removeEventListener("input", finishAfterTyping);
    };
  }, [onDone, openPrompt, step]);

  if (step === "canvas") {
    return (
      <Coachmark
        selectors={canvasSelectors}
        placement="bottom-right"
        eyebrow="Blank canvas"
        title="This is where your dashboard takes shape."
        copy="Widgets, notes, and drawings will appear here. Next, describe what you want to add."
        stepLabel="Step 2 of 3"
        primaryLabel="Show prompt"
        primaryIcon="arrow"
        secondaryLabel="Skip"
        onPrimary={() => setStep("prompt")}
        onSecondary={onDone}
        onClose={onDone}
      />
    );
  }

  return (
    <Coachmark
      selectors={promptSelectors}
      placement="bottom-right"
      eyebrow={introSearchAvailable ? "First search included" : "Prompt bar"}
      title="Type what you want to build."
      copy={
        introSearchAvailable
          ? "Try a real request like a Tesla stock tracker or AI news timeline. Once you start typing, the tour gets out of the way."
          : "Ask for a stock tracker, news timeline, table, or chart. Once you start typing, the tour gets out of the way."
      }
      stepLabel="Step 3 of 3"
      primaryLabel="Finish tour"
      primaryIcon="check"
      secondaryLabel="Back"
      onPrimary={onDone}
      onSecondary={() => setStep("canvas")}
      onClose={onDone}
    />
  );
}
