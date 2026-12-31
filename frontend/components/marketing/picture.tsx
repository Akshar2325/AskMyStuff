import Image from "next/image";
import type { Picture as Shot } from "@/lib/pictures";
import { cn } from "@/lib/utils";

/** The files are small already. Served as they are, their address in search results stays the same. */
export function Picture({
  picture: { src, width, height, alt },
  first = false,
  className,
}: {
  picture: Shot;
  first?: boolean;
  className?: string;
}) {
  return (
    <Image
      unoptimized
      src={src}
      width={width}
      height={height}
      alt={alt}
      preload={first}
      className={cn("h-auto w-full rounded-lg border border-hairline", className)}
    />
  );
}
