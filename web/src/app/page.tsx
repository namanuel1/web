import { preload } from "react-dom";
import { Navbar } from "@/components/landing/Navbar";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Features } from "@/components/landing/Features";
import { UseCases } from "@/components/landing/UseCases";
import { LazyPlans } from "@/components/pricing/LazyPlans";
import { Footer } from "@/components/landing/Footer";

const MOBILE_DEMO_PRELOAD_FRAMES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const mobileDemoFrameSrc = (frameNum: number) =>
  `/workflow-frames-optimized/frame_${String(frameNum).padStart(3, "0")}-960.webp`;

export default function Home() {
  for (const frameNum of MOBILE_DEMO_PRELOAD_FRAMES) {
    preload(mobileDemoFrameSrc(frameNum), {
      as: "image",
      fetchPriority: "high",
      media: "(max-width: 640px)",
      type: "image/webp",
    });
  }

  preload("/workflow-frames-optimized/desktop-sprite-1280.webp", {
    as: "image",
    fetchPriority: "high",
    media: "(min-width: 641px)",
    type: "image/webp",
  });

  return (
    <div className="landing-page min-h-screen bg-[#161C16] text-white antialiased">
      <Navbar />
      <main>
        <Hero />
        <HowItWorks />
        <Features />
        <UseCases />

        {/* Pricing */}
        <section id="pricing" className="relative py-28 md:py-36">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#191f19] to-[#161C16]" />
          <div className="relative mx-auto max-w-[1080px] px-6 md:px-10 rel-stack-2x">
            <div className="mx-auto max-w-[480px] text-center rel-stack-1x">
              <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
                Pricing
              </p>
              <h2 className="text-[2rem] font-semibold tracking-[-0.01em] text-white md:text-[2.75rem]">
                Start free. Build anything.
              </h2>
              <p className="text-[15px] leading-[1.3] text-white/35">
                No credit card required. Upgrade as your workspace grows.
              </p>
            </div>
            <div className="mx-auto max-w-[680px]">
              <LazyPlans />
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
