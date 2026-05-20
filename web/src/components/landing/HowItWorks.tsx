"use client";

import { useRef, useEffect, useState, useSyncExternalStore } from "react";

const FRAME_INDICES = [
  1, 1, 2, 2, 3, 3, 4, 4,                                     // empty canvas (8)
  5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,                       // typing (12)
  11, 11, 11, 11,                                               // full text "tracker" — linger (4)
  15, 16, 17, 18, 19, 20,                                       // submit + AI starts building (6)
  22, 24, 26, 28, 30, 33, 36, 39, 42, 45,                      // AI building (10)
  48, 50, 52, 55, 58, 60,                                       // building continued (6)
  63, 63, 65, 65, 65, 65, 65, 65,                              // widget appears enlarged (8)
  65, 65, 65, 65, 65                                            // final enlarged widget — hold (5)
];

const TOTAL = FRAME_INDICES.length;

const UNIQUE_FRAMES = [...new Set(FRAME_INDICES)];
const SPRITE_COLUMNS = 5;
const SPRITE_ROWS = 7;
const PHONE_QUERY = "(max-width: 640px)";
const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const FRAME_TO_SPRITE_INDEX = new Map(
  UNIQUE_FRAMES.map((frameNum, index) => [frameNum, index]),
);
const preloadedMobileFrames = new Set<number>();

function getSpriteTransform(frameNum: number) {
  const spriteIndex = FRAME_TO_SPRITE_INDEX.get(frameNum) ?? 0;
  const column = spriteIndex % SPRITE_COLUMNS;
  const row = Math.floor(spriteIndex / SPRITE_COLUMNS);
  const x = column * (100 / SPRITE_COLUMNS);
  const y = row * (100 / SPRITE_ROWS);

  return `translate3d(-${x}%, -${y}%, 0)`;
}

const mobileFrameSrc = (frameNum: number) =>
  `/workflow-frames-optimized/frame_${String(frameNum).padStart(3, "0")}-960.webp`;

function preloadMobileFrame(frameNum: number) {
  if (typeof window === "undefined" || preloadedMobileFrames.has(frameNum)) return;

  preloadedMobileFrames.add(frameNum);
  const image = new window.Image();
  image.decoding = "async";
  image.src = mobileFrameSrc(frameNum);
}

function subscribeToPhoneViewport(callback: () => void) {
  if (typeof window === "undefined") return () => undefined;

  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getPhoneViewportSnapshot() {
  return typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;
}

function getServerPhoneViewportSnapshot() {
  return false;
}

const steps = [
  { label: "Start with an empty canvas", start: 0, end: 0.14 },
  { label: "Describe what you want", start: 0.14, end: 0.41 },
  { label: "AI builds your widget", start: 0.41, end: 0.8 },
  { label: "Widget is live", start: 0.8, end: 1.0 },
];

export function HowItWorks() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const isPhoneViewport = useSyncExternalStore(
    subscribeToPhoneViewport,
    getPhoneViewportSnapshot,
    getServerPhoneViewportSnapshot,
  );
  const [{ frameIdx, progress }, setAnimationState] = useState({
    frameIdx: 0,
    progress: 0,
  });
  const activeFrameNum = FRAME_INDICES[frameIdx];
  const [displayedMobileFrameNum, setDisplayedMobileFrameNum] = useState(activeFrameNum);
  const pendingMobileFrameNum =
    isPhoneViewport && activeFrameNum !== displayedMobileFrameNum ? activeFrameNum : null;

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      rafId = 0;

      const section = sectionRef.current;
      if (section) {
        const rect = section.getBoundingClientRect();
        const scrollable = section.offsetHeight - window.innerHeight;

        if (scrollable > 0) {
          const nextProgress = Math.max(0, Math.min(1, -rect.top / scrollable));
          const nextFrameIdx = Math.min(TOTAL - 1, Math.floor(nextProgress * TOTAL));

          setAnimationState((previous) => {
            if (
              previous.frameIdx === nextFrameIdx &&
              Math.abs(previous.progress - nextProgress) < 0.001
            ) {
              return previous;
            }

            return { frameIdx: nextFrameIdx, progress: nextProgress };
          });
        }
      }
    };

    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(update);
    };

    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);

  useEffect(() => {
    if (!isPhoneViewport) return;

    for (let i = frameIdx; i < Math.min(TOTAL, frameIdx + 8); i += 1) {
      preloadMobileFrame(FRAME_INDICES[i]);
    }
  }, [activeFrameNum, frameIdx, isPhoneViewport]);

  useEffect(() => {
    if (!isPhoneViewport) return;

    let cancelled = false;
    let cursor = 0;
    let timeoutId: number | undefined;

    const loadBatch = () => {
      if (cancelled) return;

      for (let count = 0; count < 5 && cursor < UNIQUE_FRAMES.length; count += 1) {
        preloadMobileFrame(UNIQUE_FRAMES[cursor]);
        cursor += 1;
      }

      if (cursor < UNIQUE_FRAMES.length) {
        timeoutId = window.setTimeout(loadBatch, 120);
      }
    };

    timeoutId = window.setTimeout(loadBatch, 250);

    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [isPhoneViewport]);

  const currentStep = steps.findIndex(
    (s) => progress >= s.start && progress < s.end
  );
  const activeStep = currentStep === -1 ? steps.length - 1 : currentStep;

  // Zoom in on chat box during typing, zoom out when AI builds
  const zoomScale = (() => {
    if (progress < 0.08) {
      // Ease into zoom during empty canvas
      return 1 + (progress / 0.08) * 0.45;
    } else if (progress < 0.36) {
      // Hold zoomed in during typing + submit
      return 1.45;
    } else if (progress < 0.48) {
      // Ease back out as AI starts building
      const t = (progress - 0.36) / 0.12;
      return 1.45 - t * 0.45;
    }
    return 1;
  })();

  // Anchor zoom at the bottom so the chat box stays fully visible
  const zoomOrigin = progress < 0.48 ? "50% 100%" : "50% 50%";

  return (
    <section
      ref={sectionRef}
      className="relative"
      style={{ height: "400vh" }}
    >
      <div className="sticky top-0 h-screen flex flex-col items-center justify-center overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#191f19] to-[#161C16]" />

        <div className="relative z-10 mx-auto w-full max-w-[1080px] px-6 md:px-10">
          {/* Header */}
          <div className="mb-8 text-center">
            <p className="mb-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
              How it works
            </p>
            <h2 className="text-[2rem] font-semibold tracking-[-0.01em] text-white md:text-[2.75rem]">
              From idea to widget in seconds
            </h2>
          </div>

          {/* Frame display */}
          <div className="relative mx-auto max-w-[820px]">
            <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d110d] shadow-2xl shadow-black/50">
              <div
                className="relative w-full transition-transform duration-300 ease-out"
                style={{
                  aspectRatio: "16/9",
                  transform: `scale(${zoomScale})`,
                  transformOrigin: zoomOrigin,
                  willChange: "transform",
                }}
              >
                <picture>
                  <source
                    media={PHONE_QUERY}
                    srcSet={mobileFrameSrc(displayedMobileFrameNum)}
                    type="image/webp"
                  />
                  <img
                    src={TRANSPARENT_PIXEL}
                    alt=""
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                    draggable={false}
                  />
                </picture>

                {pendingMobileFrameNum !== null && (
                  <picture key={pendingMobileFrameNum}>
                    <source
                      media={PHONE_QUERY}
                      srcSet={mobileFrameSrc(pendingMobileFrameNum)}
                      type="image/webp"
                    />
                    <img
                      src={TRANSPARENT_PIXEL}
                      alt=""
                      decoding="async"
                      onLoad={() => setDisplayedMobileFrameNum(pendingMobileFrameNum)}
                      className="absolute inset-0 h-full w-full object-cover opacity-0"
                      draggable={false}
                    />
                  </picture>
                )}

                <picture>
                  <source
                    media="(min-width: 641px)"
                    srcSet="/workflow-frames-optimized/desktop-sprite-1280.webp"
                    type="image/webp"
                  />
                  <img
                    src={TRANSPARENT_PIXEL}
                    alt=""
                    decoding="async"
                    fetchPriority="high"
                    className="absolute left-0 top-0 max-w-none select-none"
                    draggable={false}
                    style={{
                      width: `${SPRITE_COLUMNS * 100}%`,
                      height: `${SPRITE_ROWS * 100}%`,
                      transform: getSpriteTransform(activeFrameNum),
                      willChange: "transform",
                    }}
                  />
                </picture>
              </div>
              <div className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/[0.06]" />
            </div>

            {/* Progress bar */}
            <div className="mt-4 h-[2px] w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full bg-[#E1CA96]/60"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          </div>

          {/* Step indicators */}
          <div className="mt-8 flex items-center justify-center gap-2 md:gap-4">
            {steps.map((step, i) => (
              <div
                key={step.label}
                className="flex items-center gap-2 md:gap-4"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-all duration-500 ${
                      i <= activeStep
                        ? "bg-[#E1CA96]/20 text-[#E1CA96] ring-1 ring-[#E1CA96]/30"
                        : "bg-white/[0.04] text-white/20 ring-1 ring-white/[0.06]"
                    }`}
                  >
                    {i + 1}
                  </div>
                  <span
                    className={`text-[13px] font-medium transition-all duration-500 whitespace-nowrap ${
                      i === activeStep
                        ? "text-white/80"
                        : "text-white/20 hidden md:inline"
                    }`}
                  >
                    {step.label}
                  </span>
                </div>

                {i < steps.length - 1 && (
                  <div className="hidden h-px w-6 md:block lg:w-10">
                    <div
                      className={`h-full transition-colors duration-500 ${
                        i < activeStep ? "bg-[#E1CA96]/30" : "bg-white/[0.06]"
                      }`}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
