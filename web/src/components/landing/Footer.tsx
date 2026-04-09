"use client";

import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-white/[0.04]">
      <div className="mx-auto max-w-[1080px] px-6 md:px-10 py-16">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          {/* Brand */}
          <div className="rel-stack-1x">
            <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-[#E1CA96]">
              Modelitt
            </h3>
            <p className="max-w-[280px] text-[13px] leading-[1.3] text-white/25">
              Turn ideas into live dashboards with AI. Research, visualize,
              and share. No code required.
            </p>
          </div>

          {/* Product */}
          <div className="rel-stack-1x">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/20">
              Product
            </h4>
            <ul className="space-y-3 text-[13px]">
              <li>
                <a href="#features" className="text-white/30 transition-colors duration-200 hover:text-white/55">
                  Features
                </a>
              </li>
              <li>
                <a href="#use-cases" className="text-white/30 transition-colors duration-200 hover:text-white/55">
                  Use Cases
                </a>
              </li>
              <li>
                <a href="#pricing" className="text-white/30 transition-colors duration-200 hover:text-white/55">
                  Pricing
                </a>
              </li>
            </ul>
          </div>

          {/* Account */}
          <div className="rel-stack-1x">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/20">
              Account
            </h4>
            <ul className="space-y-3 text-[13px]">
              <li>
                <Link href="/login" className="text-white/30 transition-colors duration-200 hover:text-white/55">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/register" className="text-white/30 transition-colors duration-200 hover:text-white/55">
                  Get started
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom */}
        <div className="mt-14 flex flex-col gap-2 border-t border-white/[0.04] pt-6 text-[11px] md:flex-row md:items-center md:justify-between">
          <span className="text-white/20">
            &copy; {new Date().getFullYear()} Modelitt. All rights reserved.
          </span>
          <span className="text-white/[0.12]">
            AI-native dashboards, built for depth.
          </span>
        </div>
      </div>
    </footer>
  );
}
