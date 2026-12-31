import { hiddenPage } from "@/lib/seo";

export const metadata = hiddenPage("Verify your email");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
