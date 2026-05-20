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
const MOBILE_SPRITE_QUERY = "(max-width: 640px)";
const MOBILE_SPRITE_IMAGE =
  'image-set(url("/workflow-frames-optimized/mobile-sprite-720.webp") 1x, url("/workflow-frames-optimized/mobile-sprite-1024.webp") 2x)';
const DESKTOP_SPRITE_IMAGE =
  'url("/workflow-frames-optimized/desktop-sprite-1280.webp")';
const FRAME_TO_SPRITE_INDEX = new Map(
  UNIQUE_FRAMES.map((frameNum, index) => [frameNum, index]),
);

function getSpritePosition(frameNum: number) {
  const spriteIndex = FRAME_TO_SPRITE_INDEX.get(frameNum) ?? 0;
  const column = spriteIndex % SPRITE_COLUMNS;
  const row = Math.floor(spriteIndex / SPRITE_COLUMNS);
  const x = (column / (SPRITE_COLUMNS - 1)) * 100;
  const y = (row / (SPRITE_ROWS - 1)) * 100;

  return `${x}% ${y}%`;
}

function subscribeToMobileSprite(callback: () => void) {
  if (typeof window === "undefined") return () => undefined;

  const query = window.matchMedia(MOBILE_SPRITE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getMobileSpriteSnapshot() {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_SPRITE_QUERY).matches;
}

function getServerMobileSpriteSnapshot() {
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
  const useMobileSprite = useSyncExternalStore(
    subscribeToMobileSprite,
    getMobileSpriteSnapshot,
    getServerMobileSpriteSnapshot,
  );
  const [{ frameIdx, progress }, setAnimationState] = useState({
    frameIdx: 0,
    progress: 0,
  });
  const activeFrameNum = FRAME_INDICES[frameIdx];
  const [shouldLoadSprite, setShouldLoadSprite] = useState(false);

  useEffect(() => {
    let running = true;

    const tick = () => {
      if (!running) return;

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

      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
    return () => {
      running = false;
    };
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const loadSprite = () => {
      setShouldLoadSprite(true);
    };

    if (typeof IntersectionObserver === "undefined") {
      const rafId = requestAnimationFrame(loadSprite);
      return () => cancelAnimationFrame(rafId);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;

        observer.disconnect();
        loadSprite();
      },
      { rootMargin: "1000px 0px" },
    );

    observer.observe(section);

    return () => {
      observer.disconnect();
    };
  }, []);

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
                <div
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full bg-[#0d110d] bg-no-repeat"
                  style={{
                    backgroundImage: shouldLoadSprite
                      ? useMobileSprite
                        ? MOBILE_SPRITE_IMAGE
                        : DESKTOP_SPRITE_IMAGE
                      : undefined,
                    backgroundPosition: getSpritePosition(activeFrameNum),
                    backgroundSize: `${SPRITE_COLUMNS * 100}% ${SPRITE_ROWS * 100}%`,
                  }}
                />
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
