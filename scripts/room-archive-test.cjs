const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { join } = require("node:path");
const origin = process.env.VS_TEST_WEB_ORIGIN || "http://localhost:3000";
const room = process.env.VS_TEST_ROOM;
const code = process.env.VS_TEST_ROOM_CODE;
if (!room?.startsWith("private-fixture-") || !code)
  throw new Error("Use a disposable synthetic private room");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
    headless: true,
    args:
      process.env.VS_TEST_DISABLE_BROWSER_SANDBOX === "1"
        ? ["--no-sandbox"]
        : [],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1200 },
    });
    const streamsRes = await page.request.get(`${origin}/api/streams`);
    assert.equal(streamsRes.status(), 200);
    const streamHeaders = streamsRes.headers();
    assert.equal(streamHeaders["x-content-type-options"], "nosniff");
    assert.equal(streamHeaders["x-frame-options"], "DENY");
    assert.equal(streamHeaders["referrer-policy"], "no-referrer");
    assert.ok(streamHeaders["cache-control"]?.includes("no-store"));
    const malformed = await page.request.post(`${origin}/api/room-assets`, {
      data: "{bad",
      headers: { "content-type": "application/json" },
    });
    assert.equal(malformed.status(), 400);
    const query = (data) =>
      page.request.post(`${origin}/api/room-assets`, {
        data: { room, ...data },
      });
    assert.equal((await query({ kind: "snapshot" })).status(), 403);
    assert.equal(
      (await query({ kind: "replay", code: "wrong" })).status(),
      403,
    );
    const ticket = await (await query({ kind: "replay", code })).json();
    const tampered =
      ticket.url.slice(0, -1) + (ticket.url.endsWith("a") ? "b" : "a");
    assert.equal(
      (await page.request.get(`${origin}${tampered}`)).status(),
      404,
    );
    const range = await page.request.get(`${origin}${ticket.url}`, {
      headers: { Range: "bytes=0-63" },
    });
    assert.equal(range.status(), 206);
    assert.equal((await range.body()).length, 64);
    await page.goto(`${origin}/watch/${room}`);
    await page.getByRole("textbox", { name: "Room access code" }).fill(code);
    await page.getByRole("button", { name: "Join room" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Fork Sanitized Snapshot" }).click();
    assert.equal(
      (await download).suggestedFilename(),
      "vibestream-snapshot.zip",
    );
    await page.getByRole("button", { name: "Open replay" }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('video[aria-label="Session replay"]')
          ?.readyState >= 1,
    );
    await page.getByRole("button", { name: /Fixture build chapter/ }).click();
    const time = await page
      .getByLabel("Session replay")
      .evaluate((video) => video.currentTime);
    assert.ok(
      Math.abs(time - 2) < 0.1,
      `expected chapter seek to 2 seconds, got ${time}`,
    );
    if (process.env.VS_TEST_SCREENSHOTS)
      await page.screenshot({
        path: join(process.env.VS_TEST_SCREENSHOTS, "vibestream-replay.png"),
        fullPage: true,
      });
    console.log(
      "PASS: private archive access, invalid-ticket denial, byte ranges, browser ZIP download and replay chapter seek to 2 seconds",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
