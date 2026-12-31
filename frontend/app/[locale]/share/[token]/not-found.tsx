/* eslint-disable @next/next/no-html-link-for-pages -- see components/shared-page.tsx */
import { SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";

/** The same page for a link that was turned off, one that was mistyped and one that never was. */
export default function LinkIsOff() {
  return (
    <SharedPage>
      <SharedNotice
        title="There is no shared chat here"
        text="Its owner turned the link off, or the address is not complete. Ask the person who sent it to you for a new one."
      >
        <Button asChild variant="secondary" className="mt-2">
          <a href="/">What is AskMyStuff?</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
