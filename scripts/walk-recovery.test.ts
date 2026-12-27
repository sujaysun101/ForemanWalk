import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

const baseURL = "http://localhost:" + Number(process.env.PORT || 3000);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");

test("phone reload preserves a walk but not across scopes or after confirmation", async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
  const notes = page.getByLabel("Notes");
  await page.route("**/api/analyze", (route) => route.fulfill({ json: {
    summary: "Synthetic safety check",
    findings: [{ photoIndex: 0, title: "Missing helmet", category: "ppe", severity: "high",
      description: "Helmet missing", boundingDescription: "Left side", oshaCategory: "PPE", suggestedAction: "Wear helmet" }],
  } }));
  await page.goto("/walks/new", { waitUntil: "networkidle" });
  await notes.fill("North gate inspection");
  await click("Add photos");
  await page.setInputFiles("input[type=file]", ["gate.png", "roof.png"].map(name => ({ name, mimeType: "image/png", buffer: png })));
  await click("Read photos");
  await page.getByLabel("Corrective action").fill("Issue a red helmet");
  // A same-origin popup inherits a copy of the opener's sessionStorage.
  const opened = page.waitForEvent("popup");
  await page.evaluate(() => { window.open("/walks/new"); });
  const copy = await opened;
  await copy.waitForLoadState("networkidle");
  assert.equal(await copy.getByText("Resume walk").count(), 0, "copied tab inherited the walk");
  await copy.getByLabel("Notes").fill("Independent walk");
  await copy.getByRole("button", { name: "Discard draft" }).click();
  await copy.close();

  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await notes.count(), 0, "reload must not reset to blank details");
  await click("Resume walk");
  assert.equal(await page.getByLabel("Corrective action").inputValue(), "Issue a red helmet");

  let committed = "";
  let interrupted = false;
  const deliveries: string[] = [];
  page.on("request", request => {
    if (!request.headers()["next-action"]) return;
    const body = request.postDataBuffer()?.toString() || "";
    deliveries.push(body.match(/"submissionId":"([a-f0-9]{32})"/)?.[1] ?? "");
  });
  await page.route("**/walks/new", async route => {
    if (!route.request().headers()["next-action"]) return route.continue();
    if (!interrupted) {
      interrupted = true;
      return route.abort();
    }
    const response = await route.fetch({ maxRedirects: 0 });
    committed = response.headers()["x-action-redirect"]?.split(";")[0];
    await route.abort();
  });
  await click("Save walk and daily log");
  await page.getByText("Retry save").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await click("Retry save");
  await page.getByText("Retry save").waitFor();
  assert.match(committed, /^\/walks\/[a-f0-9]{64}$/);
  await page.unroute("**/walks/new");
  await page.reload({ waitUntil: "networkidle" });
  await click("Retry save");
  await page.waitForURL(baseURL + committed);
  await page.getByText("North gate inspection").waitFor();
  for (const name of ["gate.png", "roof.png"]) await page.getByAltText(name).waitFor();
  await page.getByText(/Issue a red helmet/).waitFor();
  assert.ok(deliveries[0]);
  assert.deepEqual(deliveries, Array(3).fill(deliveries[0]));
  console.log("Dropped response and retry both opened", committed);
  await page.goto("/walks/new", { waitUntil: "networkidle" });
  assert.equal(await notes.inputValue(), "");
  const slot = "hivis.walk.v1";
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), slot), null);
  for (const change of [{ scope: '["another-user","other-org","session"]' }, { expires: 1 }]) {
    await notes.fill("Private note");
    await page.evaluate(({ key, change }) => {
      const saved = JSON.parse(sessionStorage.getItem(key)!);
      sessionStorage.setItem(key, JSON.stringify({ ...saved, ...change }));
    }, { key: slot, change });
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await notes.inputValue(), "");
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), slot), null);
  }
  await notes.fill("Private note");
  await page.goto("/demo/walks/new", { waitUntil: "networkidle" });
  assert.equal(await notes.inputValue(), "");
  await notes.fill("Discard me");
  await click("Add photos");
  await page.setInputFiles("input[type=file]", { name: "removed.png", mimeType: "image/png", buffer: png });
  await click("Remove photo 1: removed.png");
  await page.reload({ waitUntil: "networkidle" });
  await click("Resume walk");
  assert.equal(await page.getByAltText("Selected site photo 1").count(), 0);
  await page.unroute("**/api/analyze");
  await page.route("**/api/analyze", route => route.abort());
  await page.setInputFiles("input[type=file]", { name: "unreviewed.png", mimeType: "image/png", buffer: png });
  await click("Read photos");
  await page.getByText("Save unreviewed walk").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await click("Resume walk");
  await page.getByText("Save unreviewed walk").waitFor();
  await click("Discard draft");
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await notes.inputValue(), "");
});

test("backup expiry removes the recovery prompt but keeps a live walk saveable", async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(10000);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await page.clock.install();
  await page.goto("/walks/new", { waitUntil: "networkidle" });
  const notes = page.getByLabel("Notes");
  await notes.fill("Unopened");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Resume walk").waitFor();
  await page.clock.fastForward(31 * 60_000);
  assert.equal(await notes.inputValue(), "");

  await notes.fill("Active walk");
  await page.route("**/api/analyze", route => route.abort());
  await click("Add photos");
  await page.setInputFiles("input[type=file]", { name: "live.png", mimeType: "image/png", buffer: png });
  await click("Read photos");
  await page.getByText("Save unreviewed walk").waitFor();
  await page.clock.fastForward(31 * 60_000);
  await page.waitForFunction(() => !sessionStorage.getItem("hivis.walk.v1"));
  assert.equal(await page.getByText("Save unreviewed walk").count(), 1, "expiry erased the active walk");
  await page.getByText(/backup expired/i).waitFor();
  let original = "";
  await page.route("**/walks/new", async route => {
    const id = route.request().postDataBuffer()?.toString().match(/"submissionId":"([a-f0-9]{32})"/)?.[1];
    assert.ok(id);
    if (!original) {
      original = id;
      return route.abort();
    }
    assert.equal(id, original);
    return route.continue();
  });
  await click("Save unreviewed walk");
  await page.getByText("Retry save").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("hivis.walk.v1")), null);
  await click("Retry save");
  await page.getByText("Active walk", { exact: true }).waitFor();
  await page.getByAltText("live.png").waitFor();
});
