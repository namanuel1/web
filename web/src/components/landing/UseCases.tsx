"use client";

import {
  GraduationCap,
  TrendingUp,
  Users,
  Building2,
  Briefcase,
  Search,
} from "lucide-react";
import { useIntersectionObserver } from "@/hooks/useIntersectionObserver";

const personas = [
  {
    icon: Search,
    title: "Financial Research",
    description:
      "Build due diligence dashboards with live market data, AI analysis, and competitor comparisons. All on one canvas.",
  },
  {
    icon: Building2,
    title: "Operations",
    description:
      "Create real-time ops dashboards that pull from your data sources. Monitor what matters, skip the spreadsheet.",
  },
  {
    icon: TrendingUp,
    title: "Sales & GTM",
    description:
      "Build pipeline trackers, competitive intel boards, and territory analyses that update themselves.",
  },
  {
    icon: GraduationCap,
    title: "Students & Academics",
    description:
      "Create research workspaces, data visualizations, and analysis tools. No coding background needed.",
  },
  {
    icon: Users,
    title: "Client Services",
    description:
      "Spin up client-facing dashboards and reports in minutes. Deliver more, bill less time building decks.",
  },
  {
    icon: Briefcase,
    title: "Founders & PMs",
    description:
      "Build investor dashboards, competitive landscapes, and product analytics. Tools that used to need an engineer.",
  },
];

export function UseCases() {
  const { ref, isVisible } = useIntersectionObserver({ threshold: 0.1 });

  return (
    <section id="use-cases" className="relative py-28 md:py-36">
      {/* Background */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#161C16] via-[#171e17] to-[#161C16]" />

      <div className="relative mx-auto max-w-[1080px] px-6 md:px-10">
        <div
          ref={ref}
          className={`rel-stack-2x transition-all duration-700 ${
            isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
          }`}
        >
          {/* Section header */}
          <div className="mx-auto max-w-[520px] text-center rel-stack-1x">
            <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-[#E1CA96]/60">
              Built for every workflow
            </p>
            <h2 className="text-[2rem] font-semibold tracking-[-0.01em] text-white md:text-[2.75rem]">
              One platform. Endless use cases.
            </h2>
            <p className="text-[15px] leading-[1.3] text-white/35">
              From Wall Street to ops teams, see how people build with Modelitt.
            </p>
          </div>

          {/* Card grid */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {personas.map((persona, index) => {
              const Icon = persona.icon;
              return (
                <article
                  key={persona.title}
                  className={`group flex flex-col items-center rounded-[20px] border border-white/[0.06] bg-[#1c241c] p-8 text-center transition-all duration-700 hover:-translate-y-1 hover:border-[#E1CA96]/[0.1] hover:bg-[#1f281f] ${
                    isVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-5"
                  }`}
                  style={{ transitionDelay: `${index * 70}ms` }}
                >
                  <div className="rel-stack-2x items-center">
                    {/* Icon */}
                    <div className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#E1CA96]/[0.07] ring-1 ring-[#E1CA96]/[0.08] transition-colors duration-300 group-hover:bg-[#E1CA96]/[0.1] group-hover:ring-[#E1CA96]/[0.14]">
                      <Icon className="h-5 w-5 text-[#E1CA96]/70 transition-colors duration-300 group-hover:text-[#E1CA96]/90" />
                    </div>

                    <div className="rel-stack-1x">
                      {/* Title */}
                      <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-white/90">
                        {persona.title}
                      </h3>

                      {/* Description */}
                      <p className="text-[14px] leading-[1.3] text-white/35">
                        {persona.description}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
