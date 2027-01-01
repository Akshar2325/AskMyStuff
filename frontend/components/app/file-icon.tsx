import {
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { kindOf } from "@/lib/files";

const ICONS: Record<ReturnType<typeof kindOf>, LucideIcon> = {
  pdf: FileText,
  text: FileText,
  slides: Presentation,
  table: FileSpreadsheet,
  photo: FileImage,
  page: FileCode,
};

/** The kind of a file at a glance. Its name says the same, so it is only for the eye. */
export function FileIcon({ name }: { name: string }) {
  const Icon = ICONS[kindOf(name)];
  return <Icon className="size-5 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />;
}
