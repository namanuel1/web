"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { trackEvent } from "@/lib/analytics/client";

const staticText = "AI that works the way you ";
const rotatingPhrases = [
  "do.",
  "think.",
  "move.",
];

export function Hero() {
  const staticRef = useRef<HTMLSpanElement>(null);
  const phraseRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const isPhoneViewport = window.matchMedia("(max-width: 640px)").matches;

    if (isPhoneViewport) return;

    const staticNode = staticRef.current;
    const phraseNode = phraseRef.current;
    if (!staticNode || !phraseNode) return;

    if (prefersReducedMotion) {
      staticNode.textContent = staticText;
      phraseNode.textContent = rotatingPhrases[0];
      return;
    }

    let timeoutId: number | undefined;
    let staticLength = 0;
    let phraseLength = 0;
    let phraseIndex = 0;
    let deleting = false;
    let staticComplete = false;

    const tick = () => {
      if (!staticComplete) {
        staticLength += 1;
        staticNode.textContent = staticText.slice(0, staticLength);

        if (staticLength >= staticText.length) {
          staticComplete = true;
        }

        timeoutId = window.setTimeout(tick, 50);
        return;
      }

      const phrase = rotatingPhrases[phraseIndex];

      if (!deleting) {
        phraseLength += 1;
        phraseNode.textContent = phrase.slice(0, phraseLength);

        if (phraseLength >= phrase.length) {
          deleting = true;
          timeoutId = window.setTimeout(tick, 2000);
          return;
        }

        timeoutId = window.setTimeout(tick, 50);
        return;
      }

      phraseLength -= 1;
      phraseNode.textContent = phrase.slice(0, phraseLength);

      if (phraseLength <= 0) {
        deleting = false;
        phraseIndex = (phraseIndex + 1) % rotatingPhrases.length;
      }

      timeoutId = window.setTimeout(tick, deleting ? 30 : 0);
    };

    tick();

    return () => {
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, []);

  return (
    <section className="relative isolate overflow-hidden">
      {/* ── Backgrounds ── */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-x-0 top-0 hidden h-[700px] bg-gradient-to-b from-[#1a231a] via-[#161C16] to-transparent sm:block" />
        <div className="absolute -top-40 right-[8%] hidden h-[500px] w-[500px] rounded-full bg-[#E1CA96] opacity-[0.035] blur-[200px] animate-[pulse_12s_ease-in-out_infinite] sm:block" />
        <div className="absolute top-[40%] -left-[5%] hidden h-[400px] w-[400px] rounded-full bg-[#E1CA96] opacity-[0.025] blur-[180px] animate-[pulse_14s_ease-in-out_infinite] sm:block" />
        <div
          className="absolute inset-0 hidden sm:block"
          style={{
            backgroundImage:
              "linear-gradient(rgba(225,202,150,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(225,202,150,0.025) 1px, transparent 1px)",
            backgroundSize: "72px 72px",
            maskImage: "radial-gradient(ellipse 60% 50% at 50% 35%, black 20%, transparent 70%)",
            WebkitMaskImage: "radial-gradient(ellipse 60% 50% at 50% 35%, black 20%, transparent 70%)",
          }}
        />
      </div>

      {/* ── Content ── */}
      <div className="mx-auto max-w-[1080px] px-6 md:px-10 pt-44 pb-32 md:pt-52 md:pb-40">
        <div className="mx-auto max-w-[720px] text-center rel-stack-2x">
          <div className="rel-stack-1x">
            {/* Heading — no fixed height, generous min-height so layout doesn't jump */}
            <div className="min-h-[120px] md:min-h-[160px] flex items-center justify-center">
              <h1 className="text-[2.25rem] font-semibold leading-[1.1] tracking-[-0.01em] text-white sm:text-[2.75rem] md:text-[3.5rem]">
                <span className="sr-only sm:hidden">
                  {staticText}
                  {rotatingPhrases[0]}
                </span>
                <span className="mobile-hero-typewriter sm:hidden" aria-hidden="true">
                  <span className="block">{staticText}</span>
                  <span className="block text-[#E1CA96]">
                    <span className="mobile-hero-rotator">
                      {rotatingPhrases.map((phrase) => (
                        <span key={phrase} className="mobile-hero-rotator-word">
                          {phrase}
                        </span>
                      ))}
                    </span>
                  </span>
                </span>
                <span className="hidden sm:block">
                  <span ref={staticRef} className="block" />
                  <span className="block text-[#E1CA96]">
                    <span ref={phraseRef} />
                    <span className="ml-0.5 inline-block h-[0.8em] w-[2.5px] translate-y-[0.06em] rounded-full bg-[#E1CA96] align-middle animate-[blink_0.8s_ease-in-out_infinite]" />
                  </span>
                </span>
              </h1>
            </div>

            {/* Subtitle */}
            <p className="mx-auto max-w-[520px] text-[1.05rem] leading-[1.3] text-white/40 md:text-[1.15rem]">
              Describe what you need. Get a live, interactive dashboard, powered
              by AI that builds and updates in real time.
            </p>
          </div>

          {/* CTAs */}
          <div className="flex flex-col items-center gap-3.5 sm:flex-row sm:justify-center">
            <Link
              href="/register"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "hero_get_started",
                  source_surface: "landing_hero",
                  destination: "/register",
                  logged_in: false,
                });
              }}
              className="group inline-flex h-12 items-center gap-2 rounded-full bg-[#E1CA96] px-7 text-[15px] font-semibold text-[#111] shadow-[0_0_0_1px_rgba(225,202,150,0.3),0_1px_3px_rgba(0,0,0,0.3),0_0_32px_rgba(225,202,150,0.08)] transition-all duration-300 hover:bg-[#d6bf88] hover:shadow-[0_0_0_1px_rgba(225,202,150,0.4),0_2px_6px_rgba(0,0,0,0.35),0_0_48px_rgba(225,202,150,0.12)] hover:-translate-y-px"
            >
              Get Started
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
            </Link>
            <a
              href="#features"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "hero_see_how_it_works",
                  source_surface: "landing_hero",
                  destination: "#features",
                  logged_in: false,
                });
              }}
              className="inline-flex h-12 items-center rounded-full border border-white/[0.08] px-7 text-[15px] font-medium text-white/45 transition-all duration-300 hover:border-white/[0.15] hover:text-white/65"
            >
              See how it works
            </a>
          </div>
        </div>
      </div>

      {/* Bottom fade */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#161C16] to-transparent" />
    </section>
  );
}
