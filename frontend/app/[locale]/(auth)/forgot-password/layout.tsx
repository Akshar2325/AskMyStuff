import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("forgotPassword");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
