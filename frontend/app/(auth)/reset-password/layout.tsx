import { hiddenPage } from "@/lib/seo";

export const metadata = hiddenPage("Choose a new password");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
