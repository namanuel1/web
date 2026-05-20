"use client";

import { useRef, useEffect, type RefObject } from "react";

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
const MOBILE_SPRITE_SRC = "/workflow-frames-optimized/mobile-sprite-720.webp";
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

function getMobileStepRowClass(isActive: boolean) {
  return `flex items-center gap-3 rounded-lg border px-4 py-2.5 transition-colors duration-300 ${
    isActive
      ? "border-[#E1CA96]/20 bg-[#E1CA96]/[0.06]"
      : "border-white/[0.06] bg-white/[0.025]"
  }`;
}

function getMobileStepCircleClass(isComplete: boolean) {
  return `flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-all duration-300 ${
    isComplete
      ? "bg-[#E1CA96]/15 text-[#E1CA96] ring-1 ring-[#E1CA96]/20"
      : "bg-white/[0.04] text-white/25 ring-1 ring-white/[0.06]"
  }`;
}

function getMobileStepLabelClass(isActive: boolean) {
  return `text-[14px] font-medium transition-colors duration-300 ${
    isActive ? "text-white/85" : "text-white/35"
  }`;
}

interface MobileWorkflowPreviewProps {
  sectionRef: RefObject<HTMLDivElement | null>;
  spriteRef: RefObject<HTMLImageElement | null>;
  progressRef: RefObject<HTMLDivElement | null>;
  stepRowRefs: RefObject<Array<HTMLDivElement | null>>;
  stepCircleRefs: RefObject<Array<HTMLDivElement | null>>;
  stepLabelRefs: RefObject<Array<HTMLParagraphElement | null>>;
}

function MobileWorkflowPreview({
  sectionRef,
  spriteRef,
  progressRef,
  stepRowRefs,
  stepCircleRefs,
  stepLabelRefs,
}: MobileWorkflowPreviewProps) {
  return (
    <section ref={sectionRef} className="relative h-[400vh] sm:hidden">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#191f19] to-[#161C16]" />

      <div className="sticky top-0 z-10 flex h-screen flex-col justify-center px-6 py-16">
        <div className="relative mx-auto w-full max-w-[440px]">
          <div className="mb-5 text-center">
            <p className="mb-3 text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
              How it works
            </p>
            <h2 className="text-[1.85rem] font-semibold tracking-[-0.01em] text-white">
              From idea to widget in seconds
            </h2>
          </div>

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d110d] shadow-xl shadow-black/30">
            <div className="mobile-workflow-viewport relative aspect-video overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element -- This is a transformed sprite sheet, not a responsive content image. */}
              <img
                ref={spriteRef}
                src={MOBILE_SPRITE_SRC}
                alt=""
                width={3600}
                height={2835}
                decoding="async"
                fetchPriority="high"
                loading="eager"
                className="mobile-workflow-sprite absolute left-0 top-0 select-none"
                draggable={false}
                style={{ transform: getSpriteTransform(FRAME_INDICES[0]) }}
              />
            </div>
            <div className="h-[2px] w-full overflow-hidden bg-white/[0.06]">
              <div
                ref={progressRef}
                className="mobile-workflow-progress h-full w-full origin-left bg-[#E1CA96]/60"
              />
            </div>
          </div>

          <div className="mt-5 grid gap-2">
            {steps.map((step, index) => (
              <div
                key={step.label}
                ref={(node) => {
                  stepRowRefs.current[index] = node;
                }}
                className={getMobileStepRowClass(index === 0)}
              >
                <div
                  ref={(node) => {
                    stepCircleRefs.current[index] = node;
                  }}
                  className={getMobileStepCircleClass(index === 0)}
                >
                  {index + 1}
                </div>
                <p
                  ref={(node) => {
                    stepLabelRefs.current[index] = node;
                  }}
                  className={getMobileStepLabelClass(index === 0)}
                >
                  {step.label}
                </p>
              </div>
            ))}
          </div>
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
  const mobileSectionRef = useRef<HTMLDivElement>(null);
  const mobileSpriteRef = useRef<HTMLImageElement>(null);
  const mobileProgressRef = useRef<HTMLDivElement>(null);
  const mobileStepRowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const mobileStepCircleRefs = useRef<Array<HTMLDivElement | null>>([]);
  const mobileStepLabelRefs = useRef<Array<HTMLParagraphElement | null>>([]);

  useEffect(() => {
    let running = true;
    let rafId = 0;
    const phoneQuery = window.matchMedia(PHONE_QUERY);
    let desktopFrameIdx = -1;
    let desktopProgress = -1;
    let desktopStep = -1;
    let mobileFrameIdx = -1;
    let mobileProgress = -1;
    let mobileStep = -1;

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

    const updateMobileSteps = (activeStep: number) => {
      for (let i = 0; i < steps.length; i += 1) {
        const row = mobileStepRowRefs.current[i];
        const circle = mobileStepCircleRefs.current[i];
        const label = mobileStepLabelRefs.current[i];

        if (row) row.className = getMobileStepRowClass(i === activeStep);
        if (circle) circle.className = getMobileStepCircleClass(i <= activeStep);
        if (label) label.className = getMobileStepLabelClass(i === activeStep);
      }
    };

    const getSectionProgress = (section: HTMLDivElement) => {
      const rect = section.getBoundingClientRect();
      const scrollable = section.offsetHeight - window.innerHeight;

      if (scrollable <= 0) return 0;
      return Math.max(0, Math.min(1, -rect.top / scrollable));
    };

    const tick = () => {
      if (!running) return;
      const isPhoneViewport = phoneQuery.matches;
      const section = isPhoneViewport ? mobileSectionRef.current : sectionRef.current;

      if (section) {
        const progress = getSectionProgress(section);
        const frameIdx = Math.min(TOTAL - 1, Math.floor(progress * TOTAL));
        const frameNum = FRAME_INDICES[frameIdx];

        if (isPhoneViewport) {
          if (Math.abs(progress - mobileProgress) >= 0.001) {
            mobileProgress = progress;

            if (mobileProgressRef.current) {
              mobileProgressRef.current.style.transform = `scaleX(${progress})`;
            }

            const activeStep = getActiveStep(progress);
            if (activeStep !== mobileStep) {
              mobileStep = activeStep;
              updateMobileSteps(activeStep);
            }
          }

          if (frameIdx !== mobileFrameIdx) {
            mobileFrameIdx = frameIdx;

            if (mobileSpriteRef.current) {
              mobileSpriteRef.current.style.transform = getSpriteTransform(frameNum);
            }
          }
        } else {
          if (Math.abs(progress - desktopProgress) >= 0.001) {
            desktopProgress = progress;

            if (progressRef.current) {
              progressRef.current.style.width = `${progress * 100}%`;
            }

            if (zoomRef.current) {
              zoomRef.current.style.transform = `scale(${getZoomScale(progress)})`;
              zoomRef.current.style.transformOrigin = getZoomOrigin(progress);
            }

            const activeStep = getActiveStep(progress);
            if (activeStep !== desktopStep) {
              desktopStep = activeStep;
              updateSteps(activeStep);
            }
          }

          if (frameIdx !== desktopFrameIdx) {
            desktopFrameIdx = frameIdx;

            if (desktopSpriteRef.current) {
              desktopSpriteRef.current.style.transform = getSpriteTransform(frameNum);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    updateSteps(0);
    updateMobileSteps(0);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      running = false;
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <>
      <MobileWorkflowPreview
        sectionRef={mobileSectionRef}
        spriteRef={mobileSpriteRef}
        progressRef={mobileProgressRef}
        stepRowRefs={mobileStepRowRefs}
        stepCircleRefs={mobileStepCircleRefs}
        stepLabelRefs={mobileStepLabelRefs}
      />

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
