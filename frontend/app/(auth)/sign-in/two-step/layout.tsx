import { hiddenPage } from "@/lib/seo";

export const metadata = { ...hiddenPage("Confirm it’s you"), alternates: {} };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
