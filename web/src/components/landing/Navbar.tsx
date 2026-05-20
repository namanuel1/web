"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { trackEvent } from "@/lib/analytics/client";

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const nextScrolled = window.scrollY > 10;
      setScrolled((current) => (current === nextScrolled ? current : nextScrolled));
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) setMobileMenuOpen(false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <nav
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        scrolled
          ? "bg-[#0d120d]/80 backdrop-blur-2xl shadow-[0_1px_0_rgba(225,202,150,0.05)]"
          : "bg-transparent"
      }`}
    >
      <div className="mx-auto max-w-[1080px] px-6 md:px-10">
        <div className="flex h-[60px] items-center justify-between">
          {/* Left: Logo + nav */}
          <div className="flex items-center gap-10">
            <Link
              href="/"
              className="text-[22px] text-[#E1CA96]"
              style={{ fontFamily: "var(--font-pacifico)" }}
            >
              Modelitt
            </Link>
            <div className="hidden md:flex items-center gap-8">
              <a
                href="#features"
                className="text-[13px] font-medium text-white/35 transition-colors duration-200 hover:text-white/70"
              >
                Features
              </a>
              <a
                href="#use-cases"
                className="text-[13px] font-medium text-white/35 transition-colors duration-200 hover:text-white/70"
              >
                Use Cases
              </a>
              <a
                href="#pricing"
                className="text-[13px] font-medium text-white/35 transition-colors duration-200 hover:text-white/70"
              >
                Pricing
              </a>
            </div>
          </div>

          {/* Right: CTAs */}
          <div className="hidden md:flex items-center gap-2">
            <Link
              href="/login"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "navbar_sign_in",
                  source_surface: "landing_navbar",
                  destination: "/login",
                  logged_in: false,
                });
              }}
              className="rounded-full px-5 py-2 text-[13px] font-medium text-white/45 transition-all duration-200 hover:text-white/75"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "navbar_get_started",
                  source_surface: "landing_navbar",
                  destination: "/register",
                  logged_in: false,
                });
              }}
              className="rounded-full bg-[#E1CA96] px-5 py-2 text-[13px] font-semibold text-[#111] transition-all duration-200 hover:bg-[#d6bf88]"
            >
              Get started
            </Link>
          </div>

          {/* Mobile hamburger */}
          <button
            className="md:hidden flex h-9 w-9 items-center justify-center rounded-full text-white/50 transition-colors hover:text-white/80"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          >
            {mobileMenuOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      <div
        className={`md:hidden overflow-hidden transition-all duration-300 ease-out ${
          mobileMenuOpen ? "max-h-72 opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        <div className="border-t border-white/[0.04] bg-[#0d120d]/95 px-6 pb-6 pt-4 backdrop-blur-2xl">
          <div className="flex flex-col gap-1 mb-4">
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-4 py-2.5 text-[15px] text-white/45 transition-colors hover:text-white/75"
            >
              Features
            </a>
            <a
              href="#use-cases"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-4 py-2.5 text-[15px] text-white/45 transition-colors hover:text-white/75"
            >
              Use Cases
            </a>
            <a
              href="#pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-xl px-4 py-2.5 text-[15px] text-white/45 transition-colors hover:text-white/75"
            >
              Pricing
            </a>
          </div>
          <div className="flex flex-col gap-2.5 border-t border-white/[0.04] pt-4">
            <Link
              href="/login"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "navbar_sign_in",
                  source_surface: "landing_navbar_mobile",
                  destination: "/login",
                  logged_in: false,
                });
              }}
              className="rounded-xl border border-white/[0.08] py-2.5 text-center text-[15px] font-medium text-white/50"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              onClick={() => {
                trackEvent("cta_click", {
                  cta_name: "navbar_get_started",
                  source_surface: "landing_navbar_mobile",
                  destination: "/register",
                  logged_in: false,
                });
              }}
              className="rounded-xl bg-[#E1CA96] py-2.5 text-center text-[15px] font-semibold text-[#111]"
            >
              Get started
            </Link>
          </div>
        </div>
      </div>
    </nav>
  );
}
