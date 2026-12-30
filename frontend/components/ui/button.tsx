import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary text-on-primary hover:bg-primary-active",
        secondary: "border border-hairline bg-canvas text-ink hover:border-border-strong",
        ghost: "text-body hover:bg-ink/5 hover:text-ink",
        danger: "bg-danger text-on-primary hover:bg-danger/90",
      },
      size: {
        lg: "h-13 rounded-lg px-6 text-base",
        md: "h-10 rounded-[8px] px-4 text-sm",
        sm: "h-8 rounded-sm px-3 text-sm",
        icon: "size-9 rounded-[8px]",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof button> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : "button";
  return (
    <Component
      type={asChild ? undefined : (type ?? "button")}
      className={cn(button({ variant, size }), className)}
      {...props}
    />
  );
}
