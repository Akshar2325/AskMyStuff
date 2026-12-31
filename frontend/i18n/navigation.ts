import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

/** Use these instead of next/link and next/navigation: they keep people in their language. */
export const { Link, useRouter, usePathname, getPathname } = createNavigation(routing);
