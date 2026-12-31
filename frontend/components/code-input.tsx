"use client";

import { useEffect, useId, useImperativeHandle, useRef } from "react";
import { cn } from "@/lib/utils";

const LENGTH = 6;

/**
 * Six boxes that are drawn over one real input, so that pasting, filling in a code from a message and
 * screen readers work as in any other field. It sends its form when the last figure is there.
 */
export function CodeInput({
  label,
  value,
  onChange,
  readOnly,
  autoFocus = true,
  ref,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);

  useEffect(() => {
    if (value.length === LENGTH) input.current?.form?.requestSubmit();
  }, [value]);

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-ink">
        {label}
      </label>
      <div className="group relative">
        <input
          ref={input}
          id={id}
          name="code"
          value={value}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, LENGTH))}
          // Typing goes on at the end, wherever the boxes were touched. Selecting everything still works.
          onSelect={({ currentTarget: field }) => {
            if (field.selectionStart === field.selectionEnd)
              field.setSelectionRange(value.length, value.length);
          }}
          readOnly={readOnly}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          required
          autoFocus={autoFocus}
          className="absolute inset-0 z-10 size-full cursor-text text-base opacity-0"
        />
        <div aria-hidden className="grid grid-cols-6 gap-2">
          {Array.from({ length: LENGTH }, (_, i) => (
            <span
              key={i}
              data-next={i === value.length}
              className={cn(
                "grid h-14 place-items-center rounded-sm border border-border-strong text-2xl font-medium tabular-nums sm:h-15",
                "group-focus-within:data-[next=true]:border-focus group-focus-within:data-[next=true]:outline-1 group-focus-within:data-[next=true]:outline-focus",
                value[i] && "chip-in border-yellow bg-yellow text-on-yellow",
              )}
            >
              {value[i]}
              {i === value.length && (
                <span className="hidden h-6 w-px animate-pulse bg-ink group-focus-within:block" />
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
