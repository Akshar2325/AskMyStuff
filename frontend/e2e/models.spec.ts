import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

const MODELS = ["gemini-3.8-flash", "deepseek-v4.1-flash"];

/** The API runs without keys here, so the browser is told that there are two models. */
async function offerTwo(page: Page) {
  await page.route("**/api/v1/account", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const account = await response.json();
    await route.fulfill({
      response,
      json: { ...account, ai_mode: "gemini", chat_models: MODELS },
    });
  });
  await start(page);
}

async function start(page: Page) {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
}

const asked = (page: Page) =>
  page
    .waitForRequest((request) => request.url().endsWith("/api/v1/chat"))
    .then((request) => request.postDataJSON().model);

test("someone chooses the AI, and each answer says which one wrote it", async ({ page }) => {
  await offerTwo(page);
  const box = page.getByLabel("Your question");
  await page.getByRole("button", { name: "AI model: Gemini 3.8 Flash" }).click();
  const deepseek = page.getByRole("menuitemradio", { name: /DeepSeek V4\.1 Flash/ });
  await expect(deepseek).toContainText("MegaSeek.dev");
  await deepseek.click();
  const chosen = page.getByRole("button", { name: "AI model: DeepSeek V4.1 Flash" });
  await expect(chosen).toBeVisible();

  // The first question of a new chat and the next one both go to it.
  let model = asked(page);
  await box.fill("How much is the late fee?");
  await box.press("Enter");
  expect(await model).toBe(MODELS[1]);
  await page.waitForURL("**/app/chat/**");
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible();
  // The offline stand-in is no model to name.
  await expect(page.getByText("Answered by")).toHaveCount(0);

  await page.route("**/api/v1/threads/*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.messages?.forEach((message: { parts: { type: string; data: { model: string } }[] }) =>
      message.parts
        .filter((part) => part.type === "data-answer")
        .forEach((part) => (part.data.model = MODELS[1])),
    );
    await route.fulfill({ response, json });
  });
  await page.reload();
  await expect(chosen).toBeVisible(); // kept in this browser
  const by = page.getByRole("article").getByText("DeepSeek V4.1 Flash · MegaSeek.dev");
  await expect(by).toBeVisible();
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/models-wide.png` });

  // Asking again goes to the model that is chosen now.
  await chosen.click();
  await page.getByRole("menuitemradio", { name: /Gemini 3\.8 Flash/ }).click();
  model = asked(page);
  await page.getByRole("button", { name: "Answer again" }).click();
  expect(await model).toBe(MODELS[0]);

  await page.setViewportSize({ width: 375, height: 740 });
  await page.reload();
  await expect(by).toBeVisible();
  await page.getByRole("button", { name: /^AI model/ }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await page.waitForTimeout(300);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/models-phone.png` });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("with one model there is nothing to choose", async ({ page }) => {
  await start(page);
  await expect(page.getByLabel("Your question")).toBeVisible();
  await expect(page.getByRole("button", { name: /^AI model/ })).toHaveCount(0);
});

test("a busy AI is shown as a queue, not as an error", async ({ page }) => {
  await start(page);
  const chunks = [{ type: "start" }, { type: "start-step" }, { type: "data-waiting", data: {} }];
  await page.route("**/api/v1/chat", (route) =>
    route.fulfill({
      headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
      body: chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
    }),
  );
  let goOn = () => {};
  const held = new Promise<void>((done) => (goOn = done));
  await page.route("**/api/v1/chat/*/stream", async (route) => {
    await held;
    await route.fulfill({ status: 204 });
  });
  await page.getByLabel("Your question").fill("How much is the late fee?");
  await page.keyboard.press("Enter");
  const waiting = page.getByText("The AI is very busy right now.");
  await expect(waiting).toBeVisible();
  await expect(page.getByText("Reading your files")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/models-busy.png` });
  goOn();
  await expect(waiting).toHaveCount(0);
});

test("a long chat shows what the AI only knows as a summary", async ({ page }) => {
  await start(page);
  const post = (path: string, data: object) => page.request.post(`/api/v1${path}`, { data });
  const thread = await (await post("/threads", { title: "Rent" })).json();
  for (const text of ["Rent?", "Deposit?", "Pets?", "Late fee?", "Guests?"])
    await post("/chat", { thread_id: thread.id, text });
  const line = page.getByText("The AI remembers everything above this line as a short summary");
  await page.goto(`/app/chat/${thread.id}`);
  await expect(page.getByRole("article")).toHaveCount(5);
  await expect(line).toHaveCount(0); // ten messages are read in full
  await post("/chat", { thread_id: thread.id, text: "Repairs?" });
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(6);
  await expect(line).toHaveCount(1);
  const [above, at, below] = await Promise.all(
    [page.getByRole("article").nth(0), line, page.getByRole("article").nth(1)].map(
      async (item) => (await item.boundingBox())!.y,
    ),
  );
  expect(above < at && at < below).toBe(true);
  await expectAccessible(page);
  await line.scrollIntoViewIfNeeded();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/models-long.png` });
});
