"use client";

import { Mic } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { heardText, newRecognition, type Recognition, voiceFor } from "@/lib/voice";

/** Writes what is said into the question box. It is never sent by itself, so it can be checked. */
export function VoiceButton({ text, onText }: { text: string; onText: (text: string) => void }) {
  const t = useTranslations("chat.voice");
  const language = useLocale();
  const [able] = useState(() => newRecognition() !== null);
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (!able) return null;

  const start = () => {
    const recognition = newRecognition()!;
    const before = text.trim();
    recognition.lang = voiceFor(language);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) =>
      onText([before, heardText(event)].filter(Boolean).join(" ").slice(0, 4000));
    recognition.onerror = ({ error }) => {
      if (error === "not-allowed" || error === "service-not-allowed") toast.error(t("blocked"));
      else if (error !== "aborted" && error !== "no-speech") toast.error(t("failed"));
    };
    recognition.onend = () => {
      active.current = null;
      setListening(false);
    };
    active.current = recognition;
    recognition.start();
    setListening(true);
  };
  const label = t(listening ? "stop" : "start");

  return (
    <Tip label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-pressed={listening}
        onClick={() => (listening ? active.current?.stop() : start())}
        className={cn(listening && "bg-yellow text-on-yellow hover:bg-yellow hover:text-on-yellow")}
      >
        <Mic className={cn(listening && "motion-safe:animate-pulse")} strokeWidth={1.5} />
      </Button>
    </Tip>
  );
}
