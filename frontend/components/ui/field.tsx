import { useId } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-sm border border-hairline bg-canvas px-4 text-base text-ink placeholder:text-quiet hover:border-border-strong focus-visible:border-focus focus-visible:outline-1 focus-visible:outline-offset-0 aria-invalid:border-danger sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  action,
  ...props
}: React.ComponentProps<"input"> & { label: string; hint?: string; action?: React.ReactNode }) {
  const id = useId();
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-sm">
        <label htmlFor={id} className="font-medium text-ink">
          {label}
        </label>
        {action}
      </div>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && (
        <p id={`${id}-hint`} className="mt-2 text-sm text-quiet">
          {hint}
        </p>
      )}
    </div>
  );
}
