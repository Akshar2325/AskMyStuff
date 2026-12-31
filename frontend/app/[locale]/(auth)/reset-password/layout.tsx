import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("resetPassword");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
