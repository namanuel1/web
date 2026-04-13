import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Inter, Pacifico, Lora } from "next/font/google";
import { Suspense } from "react";
import AuthProvider from "./components/AuthProvider";
import AnalyticsProvider from "./components/AnalyticsProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
});

const pacifico = Pacifico({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-pacifico",
});

const lora = Lora({
  subsets: ["latin"],
  variable: "--font-lora",
});

export const metadata: Metadata = {
  title: "Modelitt - AI Dashboard",
  description: "AI-native dashboards that research, build, and update in real time.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

  return (
    <html lang="en" className={`${inter.className} ${pacifico.variable} ${lora.variable} h-full`}>
      <head>
        {measurementId ? (
          <>
            <Script
              id="ga-bootstrap"
              strategy="afterInteractive"
              dangerouslySetInnerHTML={{
                __html: `
                  window.dataLayer = window.dataLayer || [];
                  function gtag(){dataLayer.push(arguments);}
                  window.gtag = window.gtag || gtag;
                  gtag('js', new Date());
                  gtag('config', '${measurementId}', {
                    send_page_view: false,
                    allow_google_signals: false,
                    allow_ad_personalization_signals: false
                  });
                `,
              }}
            />
            <Script
              id="ga-script"
              src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
              strategy="afterInteractive"
            />
          </>
        ) : null}
      </head>
      <body className="h-full">
        <AuthProvider>
          <Suspense fallback={null}>
            <AnalyticsProvider />
          </Suspense>
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
