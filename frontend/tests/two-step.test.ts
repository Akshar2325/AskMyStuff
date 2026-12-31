import { createFormatter } from "next-intl";
import { expect, it } from "vitest";
import { backupCodesFile } from "@/lib/backup-codes";
import { passkeyName, passkeyProblem } from "@/lib/passkeys";
import english from "@/messages/en.json";
import { sheet } from "./words";

const made = (authenticatorAttachment: "platform" | "cross-platform", transports: string[]) => ({
  authenticatorAttachment,
  response: { clientDataJSON: "", attestationObject: "", transports },
});
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";

it("names a passkey after the device that keeps it", () => {
  expect(passkeyName(made("platform", ["internal"]), IPHONE)).toBe("iPhone");
  expect(passkeyName(made("platform", ["internal"]), ANDROID)).toBe("Android device");
  expect(passkeyName(made("platform", ["internal"]), MAC)).toBe("Mac");
  expect(passkeyName(made("platform", []), "something new")).toBe("This device");
  // Kept somewhere else, so this browser's own name would be wrong.
  expect(passkeyName(made("cross-platform", ["hybrid", "internal"]), MAC)).toBe("Phone or tablet");
  expect(passkeyName(made("cross-platform", ["usb"]), MAC)).toBe("Security key");
});

it("explains what the browser's window ended with", () => {
  const problem = (name: string) => passkeyProblem(Object.assign(new Error("technical"), { name }));
  expect(problem("NotAllowedError")).toBe("passkey_not_used");
  expect(problem("InvalidStateError")).toBe("passkey_exists");
  expect(problem("NotSupportedError")).toBe("passkey_no_place");
  for (const name of ["NotAllowedError", "InvalidStateError", "NotSupportedError", "Error"])
    expect(english.errors).toHaveProperty(problem(name));
});

it("writes backup codes to a file that says whose they are", () => {
  const file = backupCodesFile(sheet, createFormatter({ locale: "en" }), {
    email: "ann@example.com",
    codes: ["aaaa-bbbb-cccc", "dddd-eeee-ffff"],
    made: new Date(2026, 6, 1),
  });
  expect(file).toContain("Made on July 1, 2026.");
  expect(file).toContain("ann@example.com");
  expect(file).toContain("\r\naaaa-bbbb-cccc\r\ndddd-eeee-ffff\r\n");
});
