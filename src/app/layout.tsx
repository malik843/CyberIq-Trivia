import type { Metadata } from "next";
import { Geist, Lilita_One } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const playful = Lilita_One({
  weight: "400",
  variable: "--font-playful",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Identiko IQ Test",
  description: "Test your cyber instincts with Identiko and learn how Identiko protect your identity .",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${playful.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

