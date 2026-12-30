"use client";

import { DropdownMenu as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";

export const Menu = Primitive.Root;
export const MenuTrigger = Primitive.Trigger;

export function MenuContent({
  className,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={6}
        className={cn(
          "enter z-50 origin-(--radix-dropdown-menu-content-transform-origin) min-w-44 rounded-md border border-hairline bg-canvas p-1 shadow-lg",
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function MenuItem({
  className,
  danger,
  ...props
}: React.ComponentProps<typeof Primitive.Item> & { danger?: boolean }) {
  return (
    <Primitive.Item
      className={cn(
        "flex h-9 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm text-ink outline-none data-disabled:opacity-50 data-highlighted:bg-ink/5 [&_svg]:size-4 [&_svg]:text-quiet",
        danger && "text-danger [&_svg]:text-danger",
        className,
      )}
      {...props}
    />
  );
}
