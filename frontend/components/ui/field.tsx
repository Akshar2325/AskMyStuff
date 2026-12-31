"use client";

import { Check, Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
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

/** A password can be shown to check it. With minLength it also counts up to that length. */
export function PasswordField({
  minLength,
  onChange,
  ...props
}: Omit<React.ComponentProps<typeof Field>, "type" | "hint">) {
  const t = useTranslations("common");
  const [shown, setShown] = useState(false);
  const [length, setLength] = useState(0);
  const enough = minLength !== undefined && length >= minLength;
  const Icon = shown ? EyeOff : Eye;
  return (
    <div>
      <div className="relative">
        <Field
          {...props}
          type={shown ? "text" : "password"}
          minLength={minLength}
          className="pr-11"
          onChange={(event) => {
            setLength(event.target.value.length);
            onChange?.(event);
          }}
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-label={t("showPassword")}
          onClick={() => setShown(!shown)}
          className="absolute right-1 bottom-1 grid size-9 place-items-center rounded-sm text-quiet transition-colors duration-150 hover:text-ink"
        >
          <Icon key={String(shown)} className="pop size-4" strokeWidth={1.5} aria-hidden />
        </button>
      </div>
      {minLength !== undefined && (
        <div className="mt-2.5 flex items-center gap-3 text-sm text-quiet">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-strong" aria-hidden>
            <span
              className={cn(
                "block h-full origin-left rounded-full transition-[transform,background-color] duration-300 ease-out",
                enough ? "bg-success" : "bg-yellow",
              )}
              style={{ transform: `scaleX(${Math.min(1, length / minLength)})` }}
            />
          </span>
          <span className="flex items-center gap-1.5">
            {enough && <Check className="pop size-4 text-success" strokeWidth={2} aria-hidden />}
            {t("atLeast", { count: minLength })}
          </span>
        </div>
      )}
    </div>
  );
}
