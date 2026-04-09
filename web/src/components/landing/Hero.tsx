"use client";

import { useState, useEffect } from "react";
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
  const [displayedStatic, setDisplayedStatic] = useState("");
  const [displayedPhrase, setDisplayedPhrase] = useState("");
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [isTyping, setIsTyping] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const staticComplete = displayedStatic.length >= staticText.length;

  useEffect(() => {
    let timeout: NodeJS.Timeout;

    if (!staticComplete) {
      if (displayedStatic.length < staticText.length) {
        timeout = setTimeout(() => {
          setDisplayedStatic(staticText.slice(0, displayedStatic.length + 1));
        }, 50);
      }
      return () => clearTimeout(timeout);
    }

    const currentPhrase = rotatingPhrases[phraseIndex];

    if (isTyping && !isDeleting) {
      if (displayedPhrase.length < currentPhrase.length) {
        timeout = setTimeout(() => {
          setDisplayedPhrase(currentPhrase.slice(0, displayedPhrase.length + 1));
        }, 50);
      } else {
        timeout = setTimeout(() => {
          setIsTyping(false);
          setIsDeleting(true);
        }, 2000);
      }
    } else if (isDeleting) {
      if (displayedPhrase.length > 0) {
        timeout = setTimeout(() => {
          setDisplayedPhrase(displayedPhrase.slice(0, -1));
        }, 30);
      } else {
        timeout = setTimeout(() => {
          setIsDeleting(false);
          setIsTyping(true);
          setPhraseIndex((prev) => (prev + 1) % rotatingPhrases.length);
        }, 0);
      }
    }

    return () => clearTimeout(timeout);
  }, [displayedStatic, displayedPhrase, phraseIndex, isTyping, isDeleting, staticComplete]);

  return (
    <section className="relative isolate overflow-hidden">
      {/* ── Backgrounds ── */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-x-0 top-0 h-[700px] bg-gradient-to-b from-[#1a231a] via-[#161C16] to-transparent" />
        <div className="absolute -top-40 right-[8%] h-[500px] w-[500px] rounded-full bg-[#E1CA96] opacity-[0.035] blur-[200px] animate-[pulse_12s_ease-in-out_infinite]" />
        <div className="absolute top-[40%] -left-[5%] h-[400px] w-[400px] rounded-full bg-[#E1CA96] opacity-[0.025] blur-[180px] animate-[pulse_14s_ease-in-out_infinite]" />
        <div
          className="absolute inset-0"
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
                <span className="block">{displayedStatic}</span>
                <span className="block text-[#E1CA96]">
                  {displayedPhrase}
                  <span className="ml-0.5 inline-block h-[0.8em] w-[2.5px] translate-y-[0.06em] rounded-full bg-[#E1CA96] align-middle animate-[blink_0.8s_ease-in-out_infinite]" />
                </span>
              </h1>
            </div>

            {/* Subtitle */}
            <p className="mx-auto max-w-[520px] text-[1.05rem] leading-[1.3] text-white/40 md:text-[1.15rem]">
              Describe what you need. Get a live, interactive dashboard, powered
              by AI that researches, builds, and updates in real time.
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
