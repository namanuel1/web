"use client";

import { memo } from "react";
import {
  BarChart3,
  FileSearch,
  TrendingUp,
  LayoutDashboard,
  LineChart,
  Newspaper,
  type LucideIcon,
} from "lucide-react";
import { useIntersectionObserver } from "@/hooks/useIntersectionObserver";

interface Feature {
  icon: LucideIcon;
  title: string;
  description: string;
}

const features: Feature[] = [
  {
    icon: BarChart3,
    title: "Live Data, On Demand",
    description:
      "Connect to real-time data sources like markets, APIs, and databases. Your canvas always reflects what's happening now.",
  },
  {
    icon: FileSearch,
    title: "AI That Builds With You",
    description:
      "Describe what you need in plain English. AI generates the interface, pulls the data, and structures the output.",
  },
  {
    icon: TrendingUp,
    title: "Dynamic, Not Static",
    description:
      "Every widget updates in real time. No manual refreshes, no stale exports. Your workspace stays alive.",
  },
  {
    icon: LayoutDashboard,
    title: "Infinite Canvas",
    description:
      "Drag, stack, and resize anything. Build the exact layout you need. No templates, no constraints.",
  },
  {
    icon: LineChart,
    title: "From Idea to Tool in Seconds",
    description:
      "What used to require a developer and a sprint? You build it in a conversation. Ship internal tools at the speed of thought.",
  },
  {
    icon: Newspaper,
    title: "Share and Collaborate",
    description:
      "Turn your canvas into a shareable dashboard, a client deliverable, or a team workspace. One click.",
  },
];

const FeatureCard = memo(
  ({ feature, index, visible }: { feature: Feature; index: number; visible: boolean }) => {
    const Icon = feature.icon;

    return (
      <div
        className={`group relative flex flex-col rounded-[20px] border border-white/[0.06] bg-[#1c241c] p-7 transition-all duration-700 ${
          visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
        } hover:-translate-y-1 hover:border-[#E1CA96]/[0.12] hover:bg-[#1f281f]`}
        style={{ transitionDelay: `${index * 80}ms` }}
      >
        {/* Top accent line on hover */}
        <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#E1CA96]/25 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />

        <div className="rel-stack-2x">
          {/* Icon */}
          <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#E1CA96]/[0.07] ring-1 ring-[#E1CA96]/[0.08]">
            <Icon className="h-[18px] w-[18px] text-[#E1CA96]/80" />
          </div>

          <div className="rel-stack-1x">
            {/* Title */}
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-white/90">
              {feature.title}
            </h3>

            {/* Description */}
            <p className="text-[14px] leading-[1.3] text-white/35">
              {feature.description}
            </p>
          </div>
        </div>
      </div>
    );
  }
);

FeatureCard.displayName = "FeatureCard";

export function Features() {
  const { ref, isVisible } = useIntersectionObserver({ threshold: 0.1 });

  return (
    <section id="features" className="relative py-28 md:py-36">
      {/* Background */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#191f19] to-[#161C16]" />

      <div className="relative mx-auto max-w-[1080px] px-6 md:px-10">
        <div
          ref={ref}
          className={`rel-stack-2x transition-all duration-700 ${
            isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
          }`}
        >
          {/* Section header */}
          <div className="mx-auto max-w-[480px] text-center rel-stack-1x">
            <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
              The platform
            </p>
            <h2 className="text-[2rem] font-semibold tracking-[-0.01em] text-white md:text-[2.75rem]">
              Your workspace. Your rules.
            </h2>
            <p className="text-[15px] leading-[1.3] text-white/35">
              AI that builds with you. Dynamic interfaces, live data, and workflows that adapt to what you need.
            </p>
          </div>

          {/* Card grid */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature, index) => (
              <FeatureCard
                key={feature.title}
                feature={feature}
                index={index}
                visible={isVisible}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
