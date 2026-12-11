import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { FloatingAssistant } from "@/components/assistant/FloatingAssistant";
import { Footer } from "@/components/Footer";
import { SmoothScroll } from "@/components/SmoothScroll";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ToastProvider } from "@/components/ToastContext";
import { PORTFOLIO } from "@/data/portfolio";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(PORTFOLIO.siteUrl),
  title: {
    default: `${PORTFOLIO.name} · ${PORTFOLIO.role}`,
    template: `%s · ${PORTFOLIO.name}`,
  },
  description: PORTFOLIO.bio,
  openGraph: {
    type: "website",
    locale: "en_US",
    url: PORTFOLIO.siteUrl,
    siteName: PORTFOLIO.name,
    title: `${PORTFOLIO.name} · ${PORTFOLIO.role}`,
    description: PORTFOLIO.bio,
  },
  twitter: {
    card: "summary_large_image",
    title: `${PORTFOLIO.name} · ${PORTFOLIO.role}`,
    description: PORTFOLIO.bio,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-bg text-fg">
        <ThemeProvider>
          <SmoothScroll />
          <ToastProvider>
            <main className="flex-1">{children}</main>
            <Footer />
            <FloatingAssistant />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
