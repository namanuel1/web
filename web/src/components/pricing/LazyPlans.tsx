"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";

type PlansComponent = ComponentType;

let plansImport: Promise<{ Plans: PlansComponent }> | null = null;

function loadPlans() {
  plansImport ??= import("./Plans").then((module) => ({ Plans: module.Plans }));
  return plansImport;
}

function PlansSkeleton() {
  return (
    <div
      className="grid w-full grid-cols-1 gap-5 md:grid-cols-2"
      aria-hidden="true"
    >
      {[0, 1].map((index) => (
        <div
          key={index}
          className="min-h-[320px] rounded-[20px] border border-white/[0.06] bg-[#1c241c]"
        />
      ))}
    </div>
  );
}

export function LazyPlans() {
  const ref = useRef<HTMLDivElement>(null);
  const [Plans, setPlans] = useState<PlansComponent | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    let cancelled = false;

    const hydratePlans = () => {
      void loadPlans().then(({ Plans: LoadedPlans }) => {
        if (!cancelled) {
          setPlans(() => LoadedPlans);
        }
      });
    };

    if (!("IntersectionObserver" in window)) {
      hydratePlans();
      return () => {
        cancelled = true;
      };
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;

        observer.disconnect();
        hydratePlans();
      },
      { rootMargin: "700px 0px" },
    );

    observer.observe(node);

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, []);

  return <div ref={ref}>{Plans ? <Plans /> : <PlansSkeleton />}</div>;
}
