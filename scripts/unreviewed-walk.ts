import assert from "node:assert/strict";
import { chromium } from "playwright";
import { sampleReading } from "../src/lib/ai";

const base = process.env.SCREENSHOT_URL ?? "http://127.0.0.1:3000";

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 1000;
      canvas.getContext("2d")!.fillText("Loading bay", 20, 980);
      return canvas.toDataURL().split(",")[1];
    }), "base64");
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
    const photo = page.getByAltText("bay.png");
    const src = await photo.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return img.getAttribute("src");
    });
    assert.ok(src);
    assert.match(src, /^\/api\/files\//);
    assert.equal(await photo.evaluate((img) => getComputedStyle(img).objectFit), "contain");
    const original = page.getByRole("link", { name: /View original.*bay\.png/i });
    assert.equal(await original.getAttribute("href"), src);
    const path = new URL(page.url()).pathname;
    const [response] = await Promise.all([
      page.waitForResponse(new URL(src, base).href),
      original.click(),
    ]);
    assert.equal(page.url(), response.url());
    assert.deepEqual(await response.body(), png);
    await page.goBack();
    await page.getByRole("heading", { name: /Unreviewed/i }).waitFor();
    assert.equal(await page.getByText(/Sample reading/).count(), 0);
    const siteSlug = (await page.locator('main a[href*="/sites/"]').first().getAttribute("href"))?.split("/").pop();
    assert.ok(siteSlug);
    await page.goto(`${base}/log`);
    const entry = page.getByRole("listitem").filter({ has: page.locator(`a[href="${path}"]`) });
    await entry.getByRole("heading", { name: /Unreviewed/i }).waitFor();
    await entry.getByText(notes, { exact: true }).waitFor();
    for (const screen of ["/dashboard", "/sites/" + siteSlug]) {
      await page.goto(base + screen);
      if (screen === "/dashboard") {
        assert.equal(await status.innerText(), `Review incomplete. ${counts}`);
      }
      const link = page.locator("section").filter({ hasText: /Check for hazards manually/i }).locator(`a[href="${path}"]`);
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
