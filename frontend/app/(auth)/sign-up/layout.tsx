import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Create an AskMyStuff account, add a file and ask your first question.",
  alternates: { canonical: "/sign-up" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
