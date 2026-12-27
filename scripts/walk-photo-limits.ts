import assert from "node:assert/strict";
import { chromium, type Request } from "playwright";

const base = process.env.SCREENSHOT_URL ?? "http://localhost:3000";

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 839 }, hasTouch: true });
    const jpeg = await page.evaluate(() => document.createElement("canvas").toDataURL("image/jpeg").split(",")[1]);
    const heavy = [2_633_000, 2_633_000, 2_633_001, 2_610_847, 2_627_496, 2_627_496];
    const posts: Request[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request);
    });

    const vercel = process.argv.includes("--vercel");
    const cases = vercel ? [
      { sizes: heavy.slice(0, 3), keep: 1, needsAnalysis: true },
      { sizes: [2_200_000, 2_200_000, 1], keep: 2, needsAnalysis: false },
      { sizes: [3_360_001], keep: 1, needsAnalysis: false },
      { sizes: [560_000, 560_000, 560_000, 560_000, 560_000, 560_000], keep: 6, needsAnalysis: true },
    ] : [
      { sizes: heavy.slice(0, 4), keep: 3, needsAnalysis: false },
      { sizes: heavy, keep: 3, needsAnalysis: false },
      { sizes: heavy.slice(0, 3), keep: 3, needsAnalysis: false },
      { sizes: [2_602_400, 2_602_400, 2_602_400], keep: 3, needsAnalysis: true },
      { sizes: [994_680, 994_680, 994_680, 994_680, 994_680, 994_676], keep: 6, needsAnalysis: true },
    ];
    for (const { sizes, keep, needsAnalysis } of cases) {
      const count = sizes.length;
      await page.goto(`${base}/walks/new`, { waitUntil: "networkidle" });
      const notes = `Photo recovery ${count} - ${crypto.randomUUID()}`;
      await page.getByLabel("Notes").fill(notes);
      await page.getByRole("button", { name: "Add photos" }).click();
      const photos = sizes.map((size, index) => {
        const buffer = Buffer.alloc(size, index);
        buffer.write(jpeg, "base64");
        return { name: `bay-${index}.jpg`, mimeType: "image/jpeg", buffer };
      });
      posts.length = 0;
      await page.setInputFiles("input[type=file]", photos);
      const remove = page.getByRole("button", { name: /Remove photo/ });
      assert.equal(await remove.count(), count, "No way to adjust the oversized selection");
      for (let left = count; left > keep; left--) {
        assert.ok(await page.getByText(/Remove photos to stay/).isVisible());
        assert.equal(await page.getByRole("button", { name: /Save unreviewed/ }).count(), 0);
        await remove.last().click();
      }
      assert.equal(posts.length, 0);
      if (needsAnalysis) {
        await page.getByRole("button", { name: "Read photos" }).click();
        await page.getByRole("button", { name: "Save walk and daily log" }).click();
        await page.getByText("Sample reading").waitFor();
      } else {
        await page.getByRole("button", { name: "Save unreviewed walk" }).click();
        await page.getByRole("heading", { name: /Unreviewed walk: photos too large for analysis/i }).waitFor();
      }
      const paths = posts.map((request) => new URL(request.url()).pathname);
      assert.deepEqual(paths, needsAnalysis ? ["/api/analyze", "/walks/new"] : ["/walks/new"]);
      for (const request of posts) {
        const bytes = Number(await request.headerValue("content-length"));
        assert.ok(bytes > 0 && bytes < (vercel ? 4_500_000 : 10 * 1024 * 1024));
        console.log(new URL(request.url()).pathname, bytes);
      }
      const retained = photos.slice(0, keep);
      await page.getByText(notes, { exact: true }).waitFor();
      assert.equal(await page.getByAltText(/^bay-\d+\.jpg$/).count(), retained.length);
      for (const photo of retained) {
        const src = await page.getByAltText(photo.name).getAttribute("src");
        assert.ok(src);
        assert.ok((await (await page.request.get(new URL(src, base).href)).body()).equals(photo.buffer));
      }
      await page.goto(`${base}/log`);
      assert.equal(await page.getByText(notes).count(), 1);
      console.log(`${count} → ${retained.length} (${needsAnalysis ? "sample" : "unreviewed"}): no oversized POST, original bytes and notes retained, one log`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
