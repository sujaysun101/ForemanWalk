import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("reopening a saved walk from Daily log leaves the mobile menu closed", async (t) => {
  const base = process.env.SCREENSHOT_URL ?? "http://127.0.0.1:3000";
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const openWalk = page.getByRole("link", { name: "Open walk" }).first();
  const menu = page.getByRole("navigation", { name: "Primary" });

  await page.goto(`${base}/log`, { waitUntil: "networkidle" });
  await openWalk.click();
  await page.waitForURL(/\/walks\//);
  const walkUrl = page.url();
  await page.getByRole("button", { name: "Open menu" }).click();
  await menu.getByRole("link", { name: "Daily log" }).click();
  await page.getByRole("heading", { name: "Daily log" }).waitFor();
  assert.equal(await menu.count(), 0, "Menu should close on Daily log");

  await openWalk.click();
  await page.waitForURL(walkUrl);
  assert.equal(await menu.count(), 0, "Menu should stay closed on return to the walk");
});
