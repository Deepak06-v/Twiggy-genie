import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "Twiggy Genie — Safe AI Food Ordering over MCP",
  description:
    "Order food naturally with Genie or any MCP-compatible AI assistant, protected by backend dietary, allergen, budget, and confirmation guardrails.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#faf8f5] text-[#1c1917]">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
