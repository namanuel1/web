import type { Metadata } from "next";
import { Inter, Pacifico, Lora } from "next/font/google";
import AuthProvider from "./components/AuthProvider";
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.className} ${pacifico.variable} ${lora.variable} h-full`}>
      <body className="h-full">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
