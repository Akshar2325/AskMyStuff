"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export function DialogContent({
  id,
  title,
  description,
  side,
  locked,
  className,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  /** Leaves out the close button, for a dialog that ends in one way only. */
  locked?: boolean;
  /** Set to dock the dialog to a screen edge, for menus and panels on small screens. */
  side?: "left" | "right";
  className?: string;
  children?: React.ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-black/55 data-[state=open]:animate-[enter_150ms_ease-out]" />
      <Primitive.Content
        id={id}
        aria-describedby={description ? undefined : ""}
        className={cn(
          "fixed z-50 bg-canvas focus-visible:outline-none",
          side
            ? "enter inset-y-0 w-[min(88vw,440px)] overflow-y-auto"
            : "enter inset-x-4 top-[max(16px,18vh)] mx-auto max-h-[80vh] max-w-md overflow-y-auto rounded-lg p-6 shadow-xl dark:border dark:border-hairline",
          side === "left" && "left-0 w-72",
          side === "right" && "right-0",
          className,
        )}
      >
        {side ? (
          <Primitive.Title className="sr-only">{title}</Primitive.Title>
        ) : (
          <>
            <Primitive.Title className="pr-8 text-title-lg text-ink">{title}</Primitive.Title>
            {!locked && (
              <Primitive.Close asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute top-4 right-4"
                  aria-label={t("close")}
                >
                  <X />
                </Button>
              </Primitive.Close>
            )}
          </>
        )}
        {description && (
          <Primitive.Description className={side ? "sr-only" : "mt-2 text-sm leading-relaxed"}>
            {description}
          </Primitive.Description>
        )}
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export function Confirm({
  title,
  description,
  action,
  onConfirm,
  children,
}: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent title={title} description={description}>
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="secondary">{t("cancel")}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="danger" onClick={onConfirm}>
              {action}
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
