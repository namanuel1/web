"use client";

import { useRef, useEffect } from "react";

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

const steps = [
  { label: "Start with an empty canvas", start: 0, end: 0.14 },
  { label: "Describe what you want", start: 0.14, end: 0.41 },
  { label: "AI builds your widget", start: 0.41, end: 0.8 },
  { label: "Widget is live", start: 0.8, end: 1.0 },
];

function getZoomScale(progress: number) {
  if (progress < 0.08) {
    return 1 + (progress / 0.08) * 0.45;
  } else if (progress < 0.36) {
    return 1.45;
  } else if (progress < 0.48) {
    const t = (progress - 0.36) / 0.12;
    return 1.45 - t * 0.45;
  }
  return 1;
}

function getZoomOrigin(progress: number) {
  return progress < 0.48 ? "50% 100%" : "50% 50%";
}

function getActiveStep(progress: number) {
  const currentStep = steps.findIndex(
    (step) => progress >= step.start && progress < step.end,
  );
  return currentStep === -1 ? steps.length - 1 : currentStep;
}

function getStepCircleClass(isActive: boolean) {
  return `flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-all duration-500 ${
    isActive
      ? "bg-[#E1CA96]/20 text-[#E1CA96] ring-1 ring-[#E1CA96]/30"
      : "bg-white/[0.04] text-white/20 ring-1 ring-white/[0.06]"
  }`;
}

function getStepLabelClass(isActive: boolean) {
  return `text-[13px] font-medium transition-all duration-500 whitespace-nowrap ${
    isActive ? "text-white/80" : "text-white/20 hidden md:inline"
  }`;
}

function getStepConnectorClass(isActive: boolean) {
  return `h-full transition-colors duration-500 ${
    isActive ? "bg-[#E1CA96]/30" : "bg-white/[0.06]"
  }`;
}

export function HowItWorks() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const mobileFrameRef = useRef<HTMLImageElement>(null);
  const mobilePendingFrameRef = useRef<HTMLImageElement>(null);
  const desktopSpriteRef = useRef<HTMLImageElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const stepCircleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stepLabelRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const stepConnectorRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    let running = true;
    let isPhoneViewport = window.matchMedia(PHONE_QUERY).matches;
    let currentFrameIdx = -1;
    let currentProgress = -1;
    let currentStep = -1;
    let displayedMobileFrameNum = FRAME_INDICES[0];
    let pendingMobileFrameNum: number | null = null;
    let pendingToken = 0;

    const phoneQuery = window.matchMedia(PHONE_QUERY);
    const handlePhoneQueryChange = () => {
      isPhoneViewport = phoneQuery.matches;
      pendingMobileFrameNum = null;
      pendingToken += 1;
    };

    phoneQuery.addEventListener("change", handlePhoneQueryChange);

    if (mobileFrameRef.current) {
      mobileFrameRef.current.src = mobileFrameSrc(displayedMobileFrameNum);
    }

    const updateSteps = (activeStep: number) => {
      for (let i = 0; i < steps.length; i += 1) {
        const circle = stepCircleRefs.current[i];
        const label = stepLabelRefs.current[i];
        const connector = stepConnectorRefs.current[i];

        if (circle) circle.className = getStepCircleClass(i <= activeStep);
        if (label) label.className = getStepLabelClass(i === activeStep);
        if (connector) connector.className = getStepConnectorClass(i < activeStep);
      }
    };

    const showMobileFrame = (frameNum: number) => {
      if (frameNum === displayedMobileFrameNum || frameNum === pendingMobileFrameNum) return;

      const pendingImage = mobilePendingFrameRef.current;
      const currentImage = mobileFrameRef.current;
      if (!pendingImage || !currentImage) return;

      pendingMobileFrameNum = frameNum;
      pendingToken += 1;
      const token = pendingToken;
      const nextSrc = mobileFrameSrc(frameNum);

      pendingImage.onload = () => {
        if (token !== pendingToken || pendingMobileFrameNum !== frameNum) return;

        currentImage.src = nextSrc;
        displayedMobileFrameNum = frameNum;
        pendingMobileFrameNum = null;
      };
      pendingImage.src = nextSrc;
    };

    const tick = () => {
      if (!running) return;
      const section = sectionRef.current;

      if (section) {
        const rect = section.getBoundingClientRect();
        const scrollable = section.offsetHeight - window.innerHeight;

        if (scrollable > 0) {
          const progress = Math.max(0, Math.min(1, -rect.top / scrollable));
          const frameIdx = Math.min(TOTAL - 1, Math.floor(progress * TOTAL));
          const frameNum = FRAME_INDICES[frameIdx];

          if (Math.abs(progress - currentProgress) >= 0.001) {
            currentProgress = progress;

            if (progressRef.current) {
              progressRef.current.style.width = `${progress * 100}%`;
            }

            if (zoomRef.current) {
              zoomRef.current.style.transform = `scale(${getZoomScale(progress)})`;
              zoomRef.current.style.transformOrigin = getZoomOrigin(progress);
            }

            const activeStep = getActiveStep(progress);
            if (activeStep !== currentStep) {
              currentStep = activeStep;
              updateSteps(activeStep);
            }
          }

          if (frameIdx !== currentFrameIdx) {
            currentFrameIdx = frameIdx;

            if (desktopSpriteRef.current) {
              desktopSpriteRef.current.style.transform = getSpriteTransform(frameNum);
            }

            if (isPhoneViewport) {
              showMobileFrame(frameNum);

              for (let i = frameIdx; i < Math.min(TOTAL, frameIdx + 8); i += 1) {
                preloadMobileFrame(FRAME_INDICES[i]);
              }
            }
          }
        }
      }

      window.requestAnimationFrame(tick);
    };

    updateSteps(0);
    window.requestAnimationFrame(tick);

    return () => {
      running = false;
      phoneQuery.removeEventListener("change", handlePhoneQueryChange);
    };
  }, []);

  useEffect(() => {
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
  }, []);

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
                ref={zoomRef}
                className="relative w-full transition-transform duration-300 ease-out"
                style={{
                  aspectRatio: "16/9",
                  transform: "scale(1)",
                  transformOrigin: "50% 100%",
                  willChange: "transform",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  ref={mobileFrameRef}
                  src={mobileFrameSrc(FRAME_INDICES[0])}
                  alt=""
                  decoding="async"
                  fetchPriority="high"
                  className="absolute inset-0 h-full w-full object-cover sm:hidden"
                  draggable={false}
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  ref={mobilePendingFrameRef}
                  src={mobileFrameSrc(FRAME_INDICES[0])}
                  alt=""
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover opacity-0 sm:hidden"
                  draggable={false}
                />

                <picture>
                  <source
                    media="(min-width: 641px)"
                    srcSet="/workflow-frames-optimized/desktop-sprite-1280.webp"
                    type="image/webp"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    ref={desktopSpriteRef}
                    src="/workflow-frames-optimized/desktop-sprite-1280.webp"
                    alt=""
                    decoding="async"
                    fetchPriority="high"
                    className="absolute left-0 top-0 hidden max-w-none select-none sm:block"
                    draggable={false}
                    style={{
                      width: `${SPRITE_COLUMNS * 100}%`,
                      height: `${SPRITE_ROWS * 100}%`,
                      transform: getSpriteTransform(FRAME_INDICES[0]),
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
                ref={progressRef}
                className="h-full rounded-full bg-[#E1CA96]/60"
                style={{ width: "0%" }}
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
                    ref={(node) => {
                      stepCircleRefs.current[i] = node;
                    }}
                    className={getStepCircleClass(i === 0)}
                  >
                    {i + 1}
                  </div>
                  <span
                    ref={(node) => {
                      stepLabelRefs.current[i] = node;
                    }}
                    className={getStepLabelClass(i === 0)}
                  >
                    {step.label}
                  </span>
                </div>

                {i < steps.length - 1 && (
                  <div className="hidden h-px w-6 md:block lg:w-10">
                    <div
                      ref={(node) => {
                        stepConnectorRefs.current[i] = node;
                      }}
                      className={getStepConnectorClass(false)}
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
