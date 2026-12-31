"use client";

import { useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";

/** Heading, fields, one button and the error, shared by every account page. */
export function AuthForm({
  title,
  intro,
  action,
  onSubmit,
  children,
  before,
  after,
  footer,
}: {
  title: string;
  intro?: string;
  action: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  children?: React.ReactNode;
  /** Other ways to sign in, above the fields. */
  before?: React.ReactNode;
  /** And below the button. */
  after?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const errorText = useErrorText();
  const { mutate, isPending, isSuccess, error } = useMutation({ mutationFn: onSubmit });
  return (
    <>
      <h1 className="text-display-xl">{title}</h1>
      {intro && <p className="mt-3 leading-relaxed">{intro}</p>}
      {before}
      <form
        className="stagger mt-8 grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          mutate(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>);
        }}
      >
        {children}
        {error && <FormError key={error.message}>{errorText(error)}</FormError>}
        <Button type="submit" size="lg" disabled={isPending || isSuccess}>
          {isPending && <Spinner />}
          {isSuccess && <Check className="pop" strokeWidth={2} />}
          {action}
        </Button>
      </form>
      {after}
      {footer && <p className="mt-6 text-sm">{footer}</p>}
    </>
  );
}

export function FormError({ children }: { children: string }) {
  return (
    <p
      role="alert"
      className="shake rounded-sm bg-danger/10 px-3 py-2.5 text-sm font-medium text-danger"
    >
      {children}
    </p>
  );
}

export const textLink = "font-medium text-link underline-offset-4 hover:underline";
