import { hiddenPage } from "@/lib/seo";

export const metadata = hiddenPage("Reset your password");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
