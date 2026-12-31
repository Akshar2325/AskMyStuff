import { publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/sign-up", "signUp");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
