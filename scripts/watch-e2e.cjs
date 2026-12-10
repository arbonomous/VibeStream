const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const { PNG } = require("pngjs");
const assert = require("node:assert/strict");
const {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const { join, resolve } = require("node:path");
const opts = {
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  headless: true,
  args:
    process.env.VS_TEST_DISABLE_BROWSER_SANDBOX === "1" ? ["--no-sandbox"] : [],
};
(async () => {
  const browser = await chromium.launch(opts);
  let helper;
  const wav = process.env.VS_TEST_AUDIO_WAV;
  const recording =
    process.env.VS_TEST_RECORDING === "1"
      ? mkdtempSync(join(tmpdir(), "vs-rec-e2e-"))
      : null;
  const workspace = mkdtempSync(join(tmpdir(), "vs-cursor-watch-"));
  const screenshots = process.env.VS_TEST_SCREENSHOTS;
  if (screenshots) mkdirSync(screenshots, { recursive: true });
  try {
    execFileSync("git", ["init", "-q", workspace]);
    execFileSync(process.execPath, [
      "scripts/workspace-event.mjs",
      workspace,
      "init",
    ]);
    const a = await browser.newPage({
      viewport: { width: 1460, height: 1200 },
    });
    const b = await browser.newPage({ viewport: { width: 900, height: 1500 } });
    for (const p of [a, b])
      p.on("pageerror", (e) => console.log("BROWSER ERROR:", e.message));
    const slug = `local-e2e-${process.pid}`;
    const route = `http://localhost:3000/watch/${slug}`;
    await Promise.all([a.goto(route), b.goto(route)]);
    await a.getByText("connected", { exact: true }).waitFor();
    await a
      .getByRole("textbox", { name: "Chat message" })
      .fill("Can the viewer see this chat?");
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await b.getByText("Can the viewer see this chat?").waitFor();
    await b
      .getByRole("textbox", { name: "Prompt suggestion" })
      .fill("Add a fast keyboard shortcut");
    await b.getByRole("button", { name: "Queue", exact: true }).click();
    await a
      .getByRole("button", { name: "Upvote Add a fast keyboard shortcut" })
      .click();
    await b
      .getByRole("button", { name: "Upvote Add a fast keyboard shortcut" })
      .getByText("2")
      .waitFor();
    helper = spawn(
      "node",
      [resolve("apps/desktop-companion/src-tauri/publish-helper.mjs")],
      {
        env: { ...process.env, VS_SLUG: slug },
        stdio: ["pipe", "pipe", "inherit"],
      },
    );
    // Accept only a synthetic fixture that has passed the Rust masking test.
    // This browser test never captures the host display.
    const masked = readFileSync(
      process.env.VS_TEST_MASKED_OUTPUT || "/tmp/vibestream-masked.png",
    );
    const png = PNG.sync.read(masked);
    const x = Number(process.env.VS_TEST_MASK_X ?? 260);
    const y = Number(process.env.VS_TEST_MASK_Y ?? 106);
    const pixelFrame =
      JSON.stringify({ png: masked.toString("base64"), privateCard: false }) +
      "\n";
    let helperLog = "";
    helper.stdout.on("data", (data) => {
      helperLog += data.toString();
    });
    const waitLog = async (needle) => {
      for (let i = 0; i < 80; i++) {
        if (helperLog.includes(needle)) return;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error(`Helper did not report ${needle}: ${helperLog}`);
    };
    const message = (channel, payload) =>
      helper.stdin.write(JSON.stringify({ channel, payload }) + "\n");
    const ready = new Promise((resolve, reject) => {
      helper.stdout.on("data", (part) => {
        if (String(part).includes("VIDEO_READY")) resolve();
      });
      helper.on("exit", (code) => reject(new Error("helper exited " + code)));
      setTimeout(() => reject(new Error("helper not ready")), 20000).unref();
    });
    helper.stdin.write(pixelFrame);
    await ready;
    await a
      .getByText("Broadcaster reports scanning", { exact: true })
      .waitFor();
    const cardImage = readFileSync(
      resolve("apps/desktop-companion/src-tauri/assets/privacy-card.png"),
    ).toString("base64");
    let privateCard = false;
    const trackFrames = setInterval(
      () =>
        helper.stdin.write(
          privateCard
            ? JSON.stringify({
                png: cardImage,
                privateCard: true,
              }) + "\n"
            : pixelFrame,
        ),
      500,
    );
    try {
      if (recording) {
        assert.deepEqual(readdirSync(recording), []);
        assert.ok(!helperLog.includes("RECORDING "));
        message("recording_start", { directory: recording });
        await waitLog("RECORDING active");
        await new Promise((r) => setTimeout(r, 1300));
      }
      message("workspace_start", { root: workspace, paths: [], events: true });
      await waitLog("SIDECAR active");
      const sample = "sk-" + "Fixture398Bs".repeat(4);
      const hook = (prompt) =>
        execFileSync(
          process.execPath,
          ["scripts/cursor-prompt-hook.mjs", "--workspace", workspace],
          {
            input: JSON.stringify({
              hook_event_name: "beforeSubmitPrompt",
              workspace_roots: [workspace],
              prompt,
              model: "Cursor synthetic fixture",
              attachments: [],
            }),
            encoding: "utf8",
          },
        );
      assert.deepEqual(JSON.parse(hook("Do not display this unmarked text")), {
        continue: true,
      });
      assert.deepEqual(
        JSON.parse(
          hook(
            `[vibestream-share]\nAdd a shortcuts panel to onboarding ${sample}`,
          ),
        ),
        { continue: true },
      );
      await Promise.all(
        [a, b].map((p) =>
          p
            .getByText("Add a shortcuts panel to onboarding [REDACTED]", {
              exact: true,
            })
            .waitFor(),
        ),
      );
      for (const p of [a, b]) {
        assert.equal(await p.getByText(sample).count(), 0);
        assert.equal(
          await p.getByText("Do not display this unmarked text").count(),
          0,
        );
      }
      console.log(
        "PASS: explicit scrubbed Cursor hook fixture reached both viewers through the production workspace sidecar; unmarked text did not",
      );
      helper.stdin.write(
        JSON.stringify({
          channel: "diff",
          payload: {
            file: "src/help.ts",
            patch: '+ export const shortcut = "K";',
          },
        }) + "\n",
      );
      helper.stdin.write(
        JSON.stringify({
          channel: "build_succeeded",
          payload: { label: "Fixture build passed" },
        }) + "\n",
      );
      for (const p of [a, b]) {
        await p.getByText("Fixture build passed").waitFor();
        await p
          .getByText("Add a shortcuts panel to onboarding [REDACTED]", {
            exact: true,
          })
          .waitFor();
        await p.waitForFunction(
          () => document.querySelector("video")?.readyState >= 2,
        );
      }
      if (recording) {
        await new Promise((r) => setTimeout(r, 1250));
        message("recording_stop", {});
        await waitLog("RECORDING saved");
        const drafts = readdirSync(recording);
        assert.equal(drafts.length, 1);
        const dir = join(recording, drafts[0]);
        const chapters = JSON.parse(
          readFileSync(join(dir, "chapters.json"), "utf8"),
        );
        assert.deepEqual(
          chapters.map((item) => item.kind),
          ["prompt_submitted", "build_succeeded"],
        );
        const output = execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            join(dir, "replay.mp4"),
          ],
          { encoding: "utf8" },
        );
        assert.ok(
          Number(output) > 1 &&
            chapters.every(
              (c) => c.offsetSeconds >= 0 && c.offsetSeconds < Number(output),
            ),
        );
        if (screenshots)
          execFileSync("ffmpeg", [
            "-y",
            "-v",
            "error",
            "-i",
            join(dir, "replay.mp4"),
            "-frames:v",
            "1",
            join(screenshots, "vibestream-recorded-masked.png"),
          ]);
        console.log(
          "PASS: LiveKit publisher opt-in and explicit stop yielded private MP4 with prompt and build chapters inside replay duration",
        );
      }
      if (wav) {
        assert.equal(await a.locator("audio").count(), 0);
        message("audio_start", { path: wav });
        await waitLog("AUDIO active");
        await Promise.all(
          [a, b].map((p) =>
            p.waitForFunction(() =>
              document
                .querySelector("audio")
                ?.srcObject?.getAudioTracks()
                .some((t) => t.readyState === "live"),
            ),
          ),
        );
        privateCard = true;
        await Promise.all(
          [a, b].map((p) =>
            p.getByText("Private window", { exact: true }).waitFor(),
          ),
        );
        await Promise.all(
          [a, b].map((p) =>
            p.waitForFunction(() => !document.querySelector("audio")),
          ),
        );
        await a.waitForFunction(() => {
          const video = document.querySelector("video");
          if (!video?.videoWidth) return false;
          const canvas = document.createElement("canvas");
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(video, 0, 0);
          const [r, g, b] = ctx.getImageData(82, 30, 1, 1).data;
          return r < 45 && g < 45 && b < 55;
        });
        if (screenshots)
          await a.screenshot({
            path: join(screenshots, "vibestream-viewer-privacy-state.png"),
            fullPage: true,
          });
        privateCard = false;
        await a
          .getByText("Broadcaster reports scanning", { exact: true })
          .waitFor();
        await a.waitForFunction(() => {
          const video = document.querySelector("video");
          if (!video?.videoWidth) return false;
          const canvas = document.createElement("canvas");
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(video, 0, 0);
          return ctx.getImageData(20, 15, 1, 1).data[0] > 210;
        });
        console.log(
          "PASS: two browsers subscribed to the explicit synthetic WAV and the privacy marker removed the audio track",
        );
      }
      if (process.env.VS_TEST_PCM_MIC === "1") {
        const noAudio = () =>
          Promise.all(
            [a, b].map((p) =>
              p.waitForFunction(() => !document.querySelector("audio")),
            ),
          );
        const hasAudio = () =>
          Promise.all(
            [a, b].map((p) =>
              p.waitForFunction(() =>
                document
                  .querySelector("audio")
                  ?.srcObject?.getAudioTracks()
                  .some((track) => track.readyState === "live"),
              ),
            ),
          );
        const tap = Buffer.alloc(1920);
        for (let i = 0; i < 960; i++)
          tap.writeInt16LE(
            Math.round(Math.sin((i * 2 * Math.PI * 440) / 48000) * 1000),
            i * 2,
          );
        // Synthetic PCM presents no physical, browser, or system microphone.
        const pulse = () => message("microphone_pcm", tap.toString("base64"));
        pulse();
        await noAudio();
        privateCard = true;
        await a.getByText("Private window", { exact: true }).waitFor();
        message("microphone_start", {});
        await new Promise((r) => setTimeout(r, 150));
        await noAudio();
        privateCard = false;
        const feed = setInterval(pulse, 20);
        try {
          await waitLog("MIC active");
          await hasAudio();
          privateCard = true;
          await noAudio();
          privateCard = false;
          await a
            .getByText("Broadcaster reports scanning", { exact: true })
            .waitFor();
          await new Promise((r) => setTimeout(r, 650));
          await noAudio();
          message("microphone_start", {});
          await hasAudio();
          message("microphone_stop", {});
          await noAudio();
        } finally {
          clearInterval(feed);
        }
        console.log(
          "PASS: synthetic live PCM stayed off until armed and refocused, reached two viewers, and never auto-resumed after a privacy cut",
        );
      }
      const media = await a
        .locator("video")
        .evaluate((v) => ({ width: v.videoWidth, height: v.videoHeight }));
      assert.deepEqual(media, { width: png.width, height: png.height });
      const display = await a.locator("video").evaluate(
        (v, { x, y }) => {
          const c = document.createElement("canvas");
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const context = c.getContext("2d");
          context.drawImage(v, 0, 0);
          return [...context.getImageData(x, y, 1, 1).data];
        },
        { x, y },
      );
      assert.ok(display[3] === 255 && display[0] < 40);
      if (screenshots) {
        await a.screenshot({
          path: join(screenshots, "vibestream-live-sandbox.png"),
          fullPage: true,
        });
        await b.screenshot({
          path: join(screenshots, "vibestream-live-narrow.png"),
          fullPage: true,
        });
      }
    } finally {
      clearInterval(trackFrames);
    }
    if (process.env.VS_TEST_FAULT === "malformed")
      helper.stdin.write("{not-json\n");
    else if (process.env.VS_TEST_FAULT !== "stalled") helper.stdin.end();
    if (process.env.VS_TEST_FAULT) await waitLog("CAPTURE halted");
    await Promise.all(
      [a, b].map(async (p) => {
        await p.locator("video").waitFor({ state: "detached", timeout: 18000 });
        await p.locator("audio").waitFor({ state: "detached", timeout: 18000 });
        await p
          .getByText("Waiting for the broadcaster")
          .waitFor({ timeout: 10000 });
      }),
    );
    if (process.env.VS_TEST_FAULT)
      console.log(
        `PASS: ${process.env.VS_TEST_FAULT} IPC closes the actual publisher for both viewers`,
      );
    await a
      .getByText("Private window", { exact: true })
      .waitFor({ state: "hidden" });
    const c = await browser.newPage({ viewport: { width: 1360, height: 950 } });
    await c.goto("http://localhost:1420");
    await c.getByText("Browser preview", { exact: true }).waitFor();
    assert.equal(
      await c
        .getByRole("button", { name: "Go live", exact: true })
        .isDisabled(),
      true,
    );
    if (screenshots)
      await c.screenshot({
        path: join(screenshots, "vibestream-broadcaster-preview.png"),
        fullPage: true,
      });
    console.log(
      "PASS: two Chromium viewers; real chat, vote, prompt, diff, chapter + OCR-masked fixture video from rtc-node; stop removed track; broadcaster browser preview cannot go live",
    );
  } finally {
    helper?.kill();
    if (recording) rmSync(recording, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
