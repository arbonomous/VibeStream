const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { join } = require("node:path");
const url = process.env.VS_TEST_WEB_ORIGIN ?? "http://localhost:3000";
const room = process.env.VS_TEST_ROOM;
const code = process.env.VS_TEST_ROOM_CODE;
if (!room?.startsWith("private-fixture-") || !code)
  throw new Error("This test requires a disposable synthetic private room");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
    headless: true,
  });
  try {
    const a = await browser.newPage({
      viewport: { width: 1300, height: 1050 },
    });
    const b = await browser.newPage();
    for (const page of [a, b]) await page.goto(`${url}/watch/${room}`);
    const direct = await b.request.post(`${url}/api/token`, { data: { room } });
    assert.equal(direct.status(), 403);
    await a
      .getByRole("textbox", { name: "Room access code" })
      .fill("not-the-code");
    await a.getByRole("button", { name: "Join room" }).click();
    await a.getByText("The room did not open. Check the room and its access code.").waitFor();
    assert.equal(await a.getByText("Chat", { exact: true }).count(), 0);
    await a.getByRole("textbox", { name: "Room access code" }).fill(code);
    await a.getByRole("button", { name: "Join room" }).click();
    await a.getByText("connected", { exact: true }).waitFor();
    await a
      .getByRole("textbox", { name: "Chat message" })
      .fill("Saved synthetic chat marker");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await a.getByText("Saved synthetic chat marker", { exact: true }).waitFor();
    assert.equal(
      await b.getByText("Saved synthetic chat marker", { exact: true }).count(),
      0,
    );
    await b.getByRole("textbox", { name: "Room access code" }).fill(code);
    await b.getByRole("button", { name: "Join room" }).click();
    await b.getByText("Saved synthetic chat marker", { exact: true }).waitFor();
    if (process.env.VS_TEST_SCREENSHOTS)
      await a.screenshot({
        path: join(
          process.env.VS_TEST_SCREENSHOTS,
          "vibestream-room-access.png",
        ),
        fullPage: true,
      });
    console.log(
      "PASS: wrong code denied before the watch UI opens; separate authorized viewer receives saved chat; direct video token request denied without access",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
