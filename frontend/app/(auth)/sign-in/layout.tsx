import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to AskMyStuff to ask questions about your own files.",
  alternates: { canonical: "/sign-in" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
