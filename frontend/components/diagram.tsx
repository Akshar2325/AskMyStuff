"use client";

import { Check, Code, Download, Maximize2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { diagramAsPng, drawDiagram } from "@/lib/diagram";

/** A Mermaid diagram in an answer. Its code is shown when it cannot be drawn. */
export function Diagram({ source }: { source: string }) {
  const t = useTranslations("diagram");
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let wanted = true;
    drawDiagram(source).then(
      (drawn) => wanted && setSvg(drawn),
      () => wanted && setFailed(true),
    );
    return () => {
      wanted = false;
    };
  }, [source]);

  if (failed)
    return (
      <>
        <p className="text-sm text-quiet">{t("failed")}</p>
        <pre>
          <code>{source}</code>
        </pre>
      </>
    );
  if (!svg)
    return (
      <p role="status" className="rounded-md border border-hairline p-6 text-sm text-quiet">
        {t("drawing")}
      </p>
    );

  // Mermaid cleans what it draws: no scripts, no links, nothing that loads.
  const picture = { __html: svg };
  const small = "size-8 text-quiet";
  return (
    <figure className="enter group/diagram rounded-md border border-hairline bg-canvas">
      <div
        role="img"
        tabIndex={0}
        aria-label={t("label")}
        className="diagram max-h-[36rem] overflow-auto rounded-t-md p-4"
        dangerouslySetInnerHTML={picture}
      />
      <div className="flex justify-end gap-0.5 border-t border-hairline px-1.5 py-1 print:hidden">
        <Button
          variant="ghost"
          size="icon"
          className={small}
          aria-label={t(copied ? "copied" : "copy")}
          title={t("copy")}
          onClick={async () => {
            await navigator.clipboard.writeText(source);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? (
            <Check className="pop text-success" strokeWidth={2} />
          ) : (
            <Code strokeWidth={1.5} />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={small}
          aria-label={t("download")}
          title={t("download")}
          onClick={async () => {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(await diagramAsPng(svg));
            link.download = "diagram.png";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
          }}
        >
          <Download strokeWidth={1.5} />
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={small}
              aria-label={t("enlarge")}
              title={t("enlarge")}
            >
              <Maximize2 strokeWidth={1.5} />
            </Button>
          </DialogTrigger>
          <DialogContent title={t("label")} className="top-[4vh] max-h-[92vh] max-w-6xl">
            <div
              role="img"
              tabIndex={0}
              aria-label={t("label")}
              className="diagram diagram-large mt-4 overflow-auto"
              dangerouslySetInnerHTML={picture}
            />
          </DialogContent>
        </Dialog>
      </div>
    </figure>
  );
}
