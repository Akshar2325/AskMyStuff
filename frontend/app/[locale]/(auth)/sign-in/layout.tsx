import { publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/sign-in", "signIn");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
