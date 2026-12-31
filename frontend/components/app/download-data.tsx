"use client";

import { Download, FileJson, Files, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { fileSize } from "@/lib/files";
import { useDownloadData, useFiles } from "@/lib/queries";

const INSIDE = [
  { icon: Files, text: "Your files, exactly as you uploaded them, in folders for your projects" },
  { icon: MessageCircle, text: "Your chats as text you can read, with their sources" },
  {
    icon: FileJson,
    text: "Everything as data for other programs: chats, summaries, memory and usage",
  },
];

const MB = 1024 * 1024;

/** One button that saves everything as a ZIP. */
export function DownloadData() {
  const { data: files } = useFiles();
  const { start, running, received } = useDownloadData();
  // Files are nearly all of it. Chats and data are small next to them.
  const expected = files?.reduce((sum, file) => sum + file.size, 0);
  return (
    <div>
      <ul className="grid gap-2.5 text-sm">
        {INSIDE.map(({ icon: Icon, text }) => (
          <li key={text} className="flex gap-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />
            {text}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="secondary" onClick={start} disabled={running}>
          {running ? <Spinner /> : <Download strokeWidth={1.5} />}
          {running ? "Preparing your download" : "Download my data"}
        </Button>
        {!running && expected !== undefined && (
          <span className="text-sm text-quiet">
            {expected < MB
              ? "One ZIP file, less than 1 MB"
              : `One ZIP file, about ${fileSize(expected)}`}
          </span>
        )}
      </div>
      {running && <Progress received={received} expected={expected ?? 0} />}
    </div>
  );
}

function Progress({ received, expected }: { received: number; expected: number }) {
  // The size is an estimate, so the bar never says that it is done.
  const part = Math.min(0.97, received / Math.max(expected, received, MB / 4));
  return (
    <div className="enter mt-5">
      <div
        role="progressbar"
        aria-label="Download of your data"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(part * 100)}
        className="h-2 overflow-hidden rounded-full bg-surface-strong"
      >
        <div
          className="h-full origin-left bg-yellow transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${part})` }}
        />
      </div>
      <p className="mt-2 text-sm text-quiet">
        {received > 0 &&
          (expected < MB
            ? `${fileSize(received)} so far. `
            : `${fileSize(received)} of about ${fileSize(expected)}. `)}
        <span role="status">You can go on using the app, but keep this tab open.</span>
      </p>
    </div>
  );
}
