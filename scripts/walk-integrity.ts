import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { sampleReading } from "../src/lib/ai";

const base = process.env.SCREENSHOT_URL ?? "http://localhost:3000";

for (const scenario of ["selection", "empty upload", "stale findings", "reviewed", "unreviewed"]) {
  test(scenario, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto(`${base}/walks/new`, { waitUntil: "networkidle" });
      const notes = `Loading bay ${crypto.randomUUID()}`;
      await page.getByLabel("Notes").fill(notes);
      await page.getByRole("button", { name: "Add photos" }).click();
      const jpeg = await page.evaluate(() => document.createElement("canvas").toDataURL("image/jpeg"));
      const photo = { name: "bay.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg.split(",")[1], "base64") };
      const empty = { ...photo, name: "empty.jpg", buffer: Buffer.alloc(0) };
      await page.setInputFiles("input[type=file]", scenario === "selection" ? [empty, photo] : [photo]);
      const read = page.getByRole("button", { name: "Read photos" });
      const fallback = page.getByRole("button", { name: "Save unreviewed walk" });
      if (scenario === "selection") {
        assert.ok(await page.getByText(/Photo 1 is empty/).isVisible(), "No empty-photo warning");
        assert.equal(await read.count() + await fallback.count(), 0);
        await page.getByRole("button", { name: /Remove photo 1/ }).click();
      }
      const reviewed = scenario === "reviewed" || scenario === "stale findings";
      await page.route("**/api/analyze", (route) => route.fulfill(
        reviewed ? { json: sampleReading(1) } : { status: 429, json: { error: "Try later" } },
      ));
      await read.click();
      const save = reviewed ? page.getByRole("button", { name: "Save walk and daily log" }) : fallback;
      await save.waitFor();

      const invalid = scenario === "empty upload" || scenario === "stale findings";
      if (invalid) {
        // Submit inconsistent data after client validation, through the real server action.
        await page.evaluate((scenario) => {
          const send = window.fetch;
          window.fetch = (url, init) => {
            const form = init?.body;
            if (form instanceof FormData) {
              const key = [...form.keys()].find((name) => name.endsWith("_payload"));
              if (key) {
                if (scenario === "empty upload") {
                  form.append(key.replace(/payload$/, "files"), new File([], "empty.jpg", { type: "image/jpeg" }));
                } else {
                  const payload = JSON.parse(String(form.get(key)));
                  if (!payload.findings[0]?.action) throw new Error("Missing assignment fixture");
                  form.set(key, JSON.stringify({ ...payload, unreviewed: true }));
                }
              }
            }
            return send(url, init);
          };
        }, scenario);
      }
      await save.click();
      const alert = page.locator('main p[role="alert"]').filter({ hasNotText: "Try later" });
      await Promise.race([alert.waitFor(), page.waitForURL(/\/walks\/(?!new)/)]);
      if (invalid) {
        assert.ok(await alert.isVisible(), `${scenario} reached saved detail`);
        assert.match(await alert.innerText(), reviewed ? /unreviewed.*findings/i : /photo 2 is empty/i);
      } else {
        await page.getByText(notes, { exact: true }).waitFor();
        await page.getByText(reviewed ? "Sample reading" : /Unreviewed walk:/).first().waitFor();
        const finding = sampleReading(1).findings[0];
        assert.equal(await page.getByRole("heading", { name: finding.title }).count(), reviewed ? 1 : 0);
        assert.equal(await page.getByText(finding.suggestedAction).count(), reviewed ? 1 : 0);
        const src = await page.getByAltText("bay.jpg").getAttribute("src");
        assert.ok(src);
        assert.deepEqual(await (await page.request.get(new URL(src, base).href)).body(), photo.buffer);
      }
      await page.goto(`${base}/log`);
      assert.equal(await page.getByText(notes).count(), invalid ? 0 : 1);
    } finally {
      await browser.close();
    }
  });
}
