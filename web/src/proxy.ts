import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = ["/", "/login", "/register"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isShareRoute = pathname === "/share" || pathname.startsWith("/share/");

  // Skip static files and API routes
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const hasAuthCookie = request.cookies.has("fb-auth");

  // Allow /verify-email for authenticated users (they may not be verified yet)
  if (pathname === "/verify-email") {
    if (!hasAuthCookie) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next();
  }

  // Authenticated user on login/register → redirect to dashboard list
  if (hasAuthCookie && PUBLIC_PATHS.includes(pathname)) {
    return NextResponse.redirect(new URL("/dashboards", request.url));
  }

  // Unauthenticated user on protected route → redirect to login
  if (!hasAuthCookie && !PUBLIC_PATHS.includes(pathname) && !isShareRoute) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
