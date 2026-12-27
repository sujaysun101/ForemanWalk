import assert from "node:assert/strict";
import { chromium } from "playwright";
import { sampleReading } from "../src/lib/ai";

const base = process.env.SCREENSHOT_URL ?? "http://127.0.0.1:3000";

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC",
      "base64",
    );
    await page.goto(`${base}/dashboard`);
    const status = page.locator("main h1 + p");
    const initial = await status.innerText();
    const pending = await page.getByRole("heading", { name: /unreviewed walk/i }).isVisible();
    assert.equal(initial.startsWith("Review incomplete."), pending);
    const counts = initial.replace(/^Review incomplete\.\s*/, "");
    assert.match(counts, /^\d+ open findings? across \d+ sites?\.$/);
    await page.goto(`${base}/walks/new`, { waitUntil: "networkidle" });
    const notes = "Check the loading bay before deliveries.";
    await page.getByLabel("Notes").fill(notes);
    await page.getByRole("button", { name: "Add photos" }).click();
    await page.setInputFiles("input[type=file]", { name: "bay.png", mimeType: "image/png", buffer: png });
    const read = page.getByRole("button", { name: "Read photos" });
    const fallback = page.getByRole("button", { name: "Save unreviewed walk" });
    assert.equal(await fallback.count(), 0);
    await page.route("**/api/analyze", (route) => route.fulfill({ json: sampleReading(1) }), { times: 1 });
    await read.click();
    await page.getByRole("button", { name: "Save walk and daily log" }).waitFor();
    await page.getByRole("button", { name: "Back" }).click();
    await page.route("**/api/analyze", (route) =>
      route.fulfill({ status: 429, json: { error: "Too many readings this hour. Try again later." } }),
    );
    await read.click();
    await page.getByText(/Too many readings/).waitFor();
    assert.ok(await fallback.isVisible(), "Missing unreviewed save after HTTP 429");
    await fallback.click();
    await page.getByRole("heading", { name: /Unreviewed/i }).waitFor();
    await page.getByText(notes, { exact: true }).waitFor();
    const src = await page.getByAltText("bay.png").getAttribute("src");
    assert.ok(src);
    assert.deepEqual(await (await page.request.get(new URL(src, base).href)).body(), png);
    assert.equal(await page.getByText(/Sample reading/).count(), 0);
    const siteSlug = (await page.locator('main a[href*="/sites/"]').first().getAttribute("href"))?.split("/").pop();
    assert.ok(siteSlug);
    const path = new URL(page.url()).pathname;
    await page.goto(`${base}/log`);
    const entry = page.getByRole("listitem").filter({ has: page.locator(`a[href="${path}"]`) });
    await entry.getByRole("heading", { name: /Unreviewed/i }).waitFor();
    await entry.getByText(notes, { exact: true }).waitFor();
    for (const screen of ["/dashboard", "/sites/" + siteSlug]) {
      await page.goto(base + screen);
      if (screen === "/dashboard") {
        assert.equal(await status.innerText(), `Review incomplete. ${counts}`);
      }
      const link = page.locator("section").filter({ hasText: /unreviewed walk/i }).locator(`a[href="${path}"]`);
      assert.ok(await link.isVisible(), `Missing unreviewed walk on ${screen}`);
    }
    await page.goto(`${base}/reports?site=${siteSlug}`);
    assert.match(await page.locator("main").innerText(), /unreviewed/i);
    console.log("429: unreviewed walk and log saved with original photo and notes, no stale findings");
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
