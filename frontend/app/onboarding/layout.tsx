import { hiddenPage } from "@/lib/seo";

export const metadata = hiddenPage("Get started");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
