"use client";

import { useRef, useEffect, useState } from "react";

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

// Unique frames that need to be available for the scroll sequence.
const UNIQUE_FRAMES = [...new Set(FRAME_INDICES)];
const PRELOAD_AHEAD = 8;
const FRAME_IMAGE_SIZES = "(min-width: 900px) 820px, calc(100vw - 48px)";

const frameSrc = (i: number) =>
  `/workflow-frames/frame_${String(i).padStart(3, "0")}.png`;

const frameWebpSrc = (i: number, width: 960 | 1920) =>
  `/workflow-frames-optimized/frame_${String(i).padStart(3, "0")}-${width}.webp`;

const frameWebpSrcSet = (i: number) =>
  `${frameWebpSrc(i, 960)} 960w, ${frameWebpSrc(i, 1920)} 1920w`;

const preloadedFrames = new Set<string>();

function getPreferredPreloadWidth(): 960 | 1920 {
  if (typeof window === "undefined") return 960;

  const viewportWidth = Math.min(window.innerWidth - 48, 820);
  const targetWidth = viewportWidth * window.devicePixelRatio;
  return targetWidth > 1100 ? 1920 : 960;
}

function preloadFrame(frameNum: number) {
  if (typeof window === "undefined") return;

  const width = getPreferredPreloadWidth();
  const cacheKey = `${frameNum}-${width}`;
  if (preloadedFrames.has(cacheKey)) return;

  preloadedFrames.add(cacheKey);
  const img = new window.Image();
  img.decoding = "async";
  img.src = frameWebpSrc(frameNum, width);
}

const steps = [
  { label: "Start with an empty canvas", start: 0, end: 0.14 },
  { label: "Describe what you want", start: 0.14, end: 0.41 },
  { label: "AI builds your widget", start: 0.41, end: 0.8 },
  { label: "Widget is live", start: 0.8, end: 1.0 },
];

export function HowItWorks() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [{ frameIdx, progress }, setAnimationState] = useState({
    frameIdx: 0,
    progress: 0,
  });
  const activeFrameNum = FRAME_INDICES[frameIdx];
  const [displayFrameNum, setDisplayFrameNum] = useState(activeFrameNum);
  const pendingFrameNum = activeFrameNum === displayFrameNum ? null : activeFrameNum;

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
    for (let i = frameIdx; i < Math.min(TOTAL, frameIdx + PRELOAD_AHEAD); i += 1) {
      preloadFrame(FRAME_INDICES[i]);
    }
  }, [frameIdx]);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: number | undefined;
    let cursor = 0;

    const loadBatch = () => {
      if (cancelled) return;

      for (let loaded = 0; loaded < 4 && cursor < UNIQUE_FRAMES.length; loaded += 1) {
        preloadFrame(UNIQUE_FRAMES[cursor]);
        cursor += 1;
      }

      if (cursor < UNIQUE_FRAMES.length) {
        timeoutId = window.setTimeout(loadBatch, 160);
      }
    };

    timeoutId = window.setTimeout(loadBatch, 700);

    return () => {
      cancelled = true;
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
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
                <picture>
                  <source
                    type="image/webp"
                    srcSet={frameWebpSrcSet(displayFrameNum)}
                    sizes={FRAME_IMAGE_SIZES}
                  />
                  <img
                    src={frameSrc(displayFrameNum)}
                    alt=""
                    loading="eager"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </picture>

                {pendingFrameNum !== null && (
                  <picture key={pendingFrameNum}>
                    <source
                      type="image/webp"
                      srcSet={frameWebpSrcSet(pendingFrameNum)}
                      sizes={FRAME_IMAGE_SIZES}
                    />
                    <img
                      src={frameSrc(pendingFrameNum)}
                      alt=""
                      loading="eager"
                      decoding="async"
                      onLoad={() => {
                        setDisplayFrameNum(pendingFrameNum);
                      }}
                      className="absolute inset-0 h-full w-full object-cover opacity-0"
                    />
                  </picture>
                )}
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
