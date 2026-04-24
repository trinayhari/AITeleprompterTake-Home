import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Teleprompter",
  description:
    "Speak, and your script auto-scrolls. Tolerates ad-libs, rephrases, and mispronunciations.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
