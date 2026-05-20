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
const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const FRAME_TO_SPRITE_INDEX = new Map(
  UNIQUE_FRAMES.map((frameNum, index) => [frameNum, index]),
);

function getSpriteTransform(frameNum: number) {
  const spriteIndex = FRAME_TO_SPRITE_INDEX.get(frameNum) ?? 0;
  const column = spriteIndex % SPRITE_COLUMNS;
  const row = Math.floor(spriteIndex / SPRITE_COLUMNS);
  const x = column * (100 / SPRITE_COLUMNS);
  const y = row * (100 / SPRITE_ROWS);

  return `translate3d(-${x}%, -${y}%, 0)`;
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

function MobileWorkflowPreview() {
  return (
    <section className="relative overflow-hidden py-20 sm:hidden">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#191f19] to-[#161C16]" />

      <div className="relative mx-auto max-w-[440px] px-6">
        <div className="mobile-scroll-reveal mb-8 text-center">
          <p className="mb-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
            How it works
          </p>
          <h2 className="text-[2rem] font-semibold tracking-[-0.01em] text-white">
            From idea to widget in seconds
          </h2>
        </div>

        <div className="mobile-scroll-reveal overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d110d] shadow-xl shadow-black/30">
          <div className="aspect-[16/10] p-3">
            <div className="flex h-full flex-col overflow-hidden rounded-lg border border-white/[0.06] bg-[#111811]">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.06] px-3">
                <div className="flex gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-white/20" />
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-white/10" />
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E1CA96]/60">
                  Live preview
                </span>
              </div>

              <div className="flex flex-1 flex-col p-3">
                <div className="rounded-lg border border-[#E1CA96]/[0.08] bg-[#171f17] p-3">
                  <p className="text-[12px] leading-[1.3] text-white/65">
                    Build a revenue tracker with live metrics and a weekly trend chart.
                  </p>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-white/[0.05] bg-white/[0.03] p-3">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-white/25">
                      Revenue
                    </p>
                    <p className="mt-1 text-[18px] font-semibold text-white/90">
                      $84.2k
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/[0.05] bg-white/[0.03] p-3">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-white/25">
                      Growth
                    </p>
                    <p className="mt-1 text-[18px] font-semibold text-[#E1CA96]">
                      +18%
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-1 items-end gap-1.5 rounded-lg border border-white/[0.05] bg-white/[0.025] px-3 pb-3">
                  {[38, 54, 45, 68, 61, 82, 74].map((height, index) => (
                    <span
                      key={index}
                      className="flex-1 rounded-t bg-[#E1CA96]/70"
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="h-[2px] w-full bg-[#E1CA96]/50" />
        </div>

        <div className="mt-7 grid gap-3">
          {steps.map((step, index) => (
            <div
              key={step.label}
              className="mobile-scroll-reveal flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.025] px-4 py-3"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#E1CA96]/15 text-[12px] font-semibold text-[#E1CA96] ring-1 ring-[#E1CA96]/20">
                {index + 1}
              </div>
              <p className="text-[14px] font-medium text-white/75">
                {step.label}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HowItWorks() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const desktopSpriteRef = useRef<HTMLImageElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const stepCircleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stepLabelRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const stepConnectorRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (window.matchMedia(PHONE_QUERY).matches) return;

    let running = true;
    let rafId = 0;
    let currentFrameIdx = -1;
    let currentProgress = -1;
    let currentStep = -1;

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
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    updateSteps(0);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      running = false;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <>
      <MobileWorkflowPreview />

      <section
        ref={sectionRef}
        className="relative hidden sm:block"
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
                  <picture>
                    <source
                      media="(min-width: 641px)"
                      srcSet="/workflow-frames-optimized/desktop-sprite-1280.webp"
                      type="image/webp"
                    />
                    <img
                      ref={desktopSpriteRef}
                      src={TRANSPARENT_PIXEL}
                      alt=""
                      decoding="async"
                      fetchPriority="high"
                      className="absolute left-0 top-0 max-w-none select-none"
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
    </>
  );
}
