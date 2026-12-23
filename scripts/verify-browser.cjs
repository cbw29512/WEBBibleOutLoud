"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const http = require("node:http");
const { chromium } = require("playwright-core");
const axeScript = require.resolve("axe-core/axe.min.js");
const root = path.resolve(__dirname, "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "data/videos.json"), "utf8"));
const merch = JSON.parse(fs.readFileSync(path.join(root, "data/merch.json"), "utf8"));
const featured = merch.featuredIds.map(id => merch.products.find(p => p.id === id));
// The test orders cards with the same shared module the renderer uses, then asserts the
// rendered page matches, so a new video has to land in its Bible-order slot to pass.
const { HOME_LAYOUT, SUPPORT_URL, BIBLE_BOOKS, collections, slugOf } = require("./bible-order.cjs");
const { stories: passages, books, sleep } = collections(catalog.videos);
// Static promise line replaced the computed "N of 66" counter and progress bar (Dec 13, 2026).

const progressLabel = "All 66 books of the Bible, read aloud word for word. New books added every week.";
const expectedSections = HOME_LAYOUT.sections.map(s => s.id);
const titlesOf = list => list.map(v => v.title);
const booksOf = list => list.map(v => v.bibleBook);
const SHORTS = "https://www.youtube.com/@webbibleoutloud/shorts";

function startStaticServer(dir) {
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon"
  };
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    if (urlPath.endsWith("/")) urlPath += "index.html";
    const file = path.normalize(path.join(dir, urlPath));
    if (!file.startsWith(dir)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox"] });
  let siteServer;
  try {
    siteServer = await startStaticServer(path.resolve(__dirname, "../site"));
    const siteOrigin = "http://127.0.0.1:" + siteServer.address().port;
    const url = pathToFileURL(path.resolve(__dirname, "../site/index.html")).href;
    for (const [width, height] of [[320, 720], [390, 844], [768, 1024], [1366, 768]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      const failures = [];
      page.on("pageerror", error => failures.push(error.message));
      await page.goto(url, { waitUntil: "domcontentloaded" });
      assert.equal(await page.locator("h1").innerText(), "Scripture,\nclearly heard.");
      assert.equal(await page.locator(".site-header .brand-title").innerText(), "Bible Out Loud");
      assert.equal(await page.locator(".feature-media").count(), 1);
      // The featured card sits straight at every width: no tilt, skew or other transform.
      assert.equal(await page.locator(".feature").evaluate(n => getComputedStyle(n).transform), "none",
        "The featured card must not be tilted at " + width + "x" + height);
      assert.equal((await page.locator(".bible-progress-label").innerText()).replace(/\s+/g, " ").trim(), progressLabel,
        "Hero progress must state the computed whole-Bible count");
      assert.equal(await page.locator(".metrics").count(), 0, "The old four-count hero strip must be gone");
      assert.equal(await page.locator(".bible-progress-bar").count(), 0, "The old progress bar must be gone");
      assert.equal(await page.locator("#shorts-button").innerText(), "Watch the Shorts on YouTube");
      assert.equal(await page.locator("#shorts-button").getAttribute("href"), SHORTS);
      assert.equal(await page.locator("a[href='https://www.youtube.com/@webbibleoutloud/shorts']").count(), 1);
      assert.equal(await page.locator("a[href*='youtube.com/shorts/']").count(), 0, "Shorts video cards should not be present");
      assert.equal(await page.locator('[data-filter="short"], [data-type="short"]').count(), 0, "Shorts cards or Shorts filter still present");
      assert.equal(await page.locator("#video-search, #load-more").count(), 0, "Old library controls still present");

      // Top to bottom: Greatest Stories Ever Told, Full Books, For Sleep, merch, support.
      const sectionOrder = await page.locator("main [data-home-section]").evaluateAll(nodes => nodes.map(n => n.dataset.homeSection));
      assert.deepEqual(sectionOrder, expectedSections, "Homepage sections are in the wrong order");

      assert.equal(await page.locator("#stories-grid .vid").count(), passages.length);
      assert.equal(await page.locator("#stories-grid .vid:visible").count(), passages.length);
      assert.equal(await page.locator('#stories-grid .vid').evaluateAll(nodes => nodes.filter(n => n.dataset.scope === "passage").length), passages.length);
      assert.deepEqual(await page.locator("#stories-grid .vid-title").allInnerTexts(), titlesOf(passages),
        "Story cards must use the exact public titles in Bible order");
      const storyLinks = await page.locator("#stories-grid .vid").evaluateAll(nodes => nodes.map(n => n.href));
      assert.equal(new Set(storyLinks).size, passages.length, "Each story card links to a unique video");
      assert.ok(storyLinks.every(link => link.startsWith("https://youtu.be/")), "Stories must open YouTube");

      assert.equal(await page.locator("#books-grid .vid").count(), books.length);
      assert.equal(await page.locator("#books-grid .vid:visible").count(), books.length);
      assert.deepEqual(await page.locator("#books-grid .vid-title").allInnerTexts(), titlesOf(books),
        "Complete book cards must use the exact public titles in Bible order");
      const bookTags = await page.locator("#books-grid .type-tag").allInnerTexts();
      assert.ok(bookTags.every(t => t.toLowerCase() === "complete book"), "Full Books section must contain complete books only");
      assert.deepEqual(await page.locator("#books-grid .vid").evaluateAll(nodes => nodes.map(n => n.dataset.book)), booksOf(books),
        "Books must appear in canonical Bible order");
      const bookLinks = await page.locator("#books-grid .vid").evaluateAll(nodes => nodes.map(n => n.href));
      assert.equal(new Set(bookLinks).size, books.length, "Each book card links to a unique video");
      assert.ok(bookLinks.every(link => /\/books\/[a-z0-9-]+\/$/.test(link)), "Full book cards must open their on-site book pages");

      assert.equal(await page.locator("#sleep-grid .vid").count(), sleep.length, "For Sleep cards must match the catalog");
      assert.equal(await page.locator("#sleep-grid .vid:visible").count(), sleep.length);
      assert.deepEqual(await page.locator("#sleep-grid .vid-title").allInnerTexts(), titlesOf(sleep),
        "For Sleep cards must use the exact public titles in Bible order");
      assert.deepEqual(await page.locator("#sleep-grid .vid").evaluateAll(nodes => nodes.map(n => n.dataset.book)), booksOf(sleep),
        "For Sleep must appear in canonical Bible order");

      // No card anywhere shows a posting date.
      const cardMeta = await page.locator(".vid-meta > span:first-child").allInnerTexts();
      assert.ok(cardMeta.length > 0 && cardMeta.every(t => /^(?:[1-3] )?[A-Za-z]+(?: [A-Za-z]+)*$/.test(t.trim())),
        "Cards must show the Bible book, never a posting date");

      // Merch shows a few real product photos, each card opening that product on the storefront.
      assert.equal(await page.locator("#shop .product").count(), featured.length);
      assert.deepEqual(await page.locator("#shop .product").evaluateAll(nodes => nodes.map(n => n.href)),
        featured.map(p => p.url), "Each merch card must link to its own storefront product page");
      assert.deepEqual(await page.locator("#shop .product-name").allInnerTexts(), featured.map(p => p.name),
        "Merch cards must show the exact storefront product titles");
      await page.locator("#shop").scrollIntoViewIfNeeded();
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll("#shop .product img")).every(i => i.complete && i.naturalWidth > 0),
        null, { timeout: 20000 });
      const photos = await page.locator("#shop .product img").evaluateAll(nodes => nodes.map(i => ({
        alt: i.alt, loading: i.loading, width: i.getAttribute("width"), height: i.getAttribute("height"),
        rendered: Math.round(i.getBoundingClientRect().width), chosen: i.currentSrc.split("/").pop()
      })));
      assert.equal(photos.length, featured.length, "Every merch card needs one photo");
      assert.deepEqual(photos.map(p => p.alt), featured.map(p => p.name),
        "Merch photo alt text must be the product title");
      assert.ok(photos.every(p => p.loading === "lazy"), "Merch photos must be lazy-loaded");
      assert.deepEqual(photos.map(p => `${p.width}x${p.height}`),
        featured.map(p => `${p.imageWidth}x${p.imageHeight}`),
        "Merch photos need width and height so the grid never shifts");
      assert.ok(photos.every(p => p.rendered > 60), "Merch photos must actually render at " + width + "px wide");
      assert.deepEqual(photos.map(p => decodeURIComponent(p.chosen)),
        featured.map(p => p.image.split("/").pop()), "Chrome should pick the WebP source");
      assert.equal(await page.locator(`#shop .shop-cta[href='${merch.shopUrl}']:visible`).count(), 1,
        "The merch section needs one prominent link to the whole storefront");
      assert.ok(!(await page.locator("#shop").innerText()).includes("$"), "Merch must not show prices");
      assert.ok((await page.locator("a[href='/merch/']").count()) >= 2, "Homepage needs Christmas sale links to /merch/");
      assert.equal(await page.locator(`#shop a[href='${SUPPORT_URL}']`).count(), 0, "Merch must not contain the Buy Me a Coffee link");
      assert.equal(await page.locator(`a[href='${SUPPORT_URL}']`).count(), 1, "Expected exactly one Buy Me a Coffee link");
      assert.equal(await page.locator(`#support a[href='${SUPPORT_URL}']:visible`).count(), 1, "The support link belongs in the support section");
      assert.equal(await page.locator("a[href='/privacy.html']").count(), 1);
      assert.ok((await page.locator("a[href='/puzzles/']").count()) >= 1, "Homepage needs a Puzzles link");
      assert.equal(await page.locator("link[href='styles.css']").count(), 1);
      await page.addScriptTag({path:axeScript});
      const audit = await page.evaluate(async () => window.axe.run(document, {runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}));
      assert.deepEqual(audit.violations.map(v=>v.id), [], "Accessibility violations on " + width + "x" + height);
      assert.deepEqual(failures, [], "page errors: " + failures.join("; "));
      await page.close();
    }
    // Book pages, book index and For Sleep page: exact title, player button, axe WCAG at phone and desktop widths.
    const slugs = books.map(v => "books/" + slugOf(v.bibleBook) + "/index.html");
    for (const rel of ["merch/index.html", "books/index.html", "sleep/index.html"].concat(slugs)) {
      for (const [width, height] of [[390, 844], [1366, 768]]) {
        const page = await browser.newPage({ viewport: { width, height } });
        const failures = [];
        page.on("pageerror", error => failures.push(error.message));
        await page.goto(pathToFileURL(path.resolve(__dirname, "../site/" + rel)).href, { waitUntil: "domcontentloaded" });
        assert.equal(await page.locator("h1").count(), 1, rel + " needs one h1");
        if (rel === "books/index.html") {
          assert.deepEqual(await page.locator("#book-pages-grid .vid-title").allInnerTexts(), titlesOf(books),
            "/books/ must list complete books in Bible order");
        }
        if (rel === "sleep/index.html") {
          assert.deepEqual(await page.locator("#sleep-grid .vid-title").allInnerTexts(), titlesOf(sleep),
            "/sleep/ must list For Sleep readings in Bible order");
          assert.equal(await page.locator("a[href='https://www.youtube.com/playlist?list=PLF5WA__O4zfE']").count(), 1,
            "/sleep/ needs the For Sleep playlist link");
        }
        if (rel === "merch/index.html") {
          assert.equal(await page.locator("#sale .product").count(), merch.products.length,
            "/merch/ must list every live product");
          assert.deepEqual(await page.locator("#sale .product").evaluateAll(nodes => nodes.map(n => n.href)),
            merch.products.map(p => p.url), "/merch/ cards must follow merch.json order");
          assert.ok((await page.locator("#sale-heading").innerText()).includes(merch.sale.headline),
            "/merch/ needs the Christmas sale headline");
          assert.ok((await page.content()).includes(merch.sale.subline) && (await page.content()).includes(merch.sale.verse),
            "/merch/ needs the approved subline and Luke 2:10 line");
          if (merch.sale.pricesLive) {
            const text = await page.locator("#sale").innerText();
            assert.ok(merch.products.every(p => text.includes("$" + Number(p.price).toFixed(2)) && text.includes("$" + Number(p.priceWas).toFixed(2))),
              "/merch/ must show sale and was-prices");
          }
        }
        if (rel.startsWith("books/") && rel !== "books/index.html") {
          const v = books.find(b => rel === "books/" + slugOf(b.bibleBook) + "/index.html");
          if (v.status === "coming_soon") {
            const c = await page.content();
            assert.ok(!c.includes(v.url) && c.includes("/assets/coming-soon/"), rel + " coming-soon page must show the coming-soon image and not link its Private video");
            assert.equal(await page.locator(".lite-play").count(), 0, rel + " coming-soon page must not embed a player");
          } else {
          assert.ok((await page.content()).includes(v.url), rel + " must link its YouTube video");
          assert.equal(await page.locator(".lite-play").count(), 1, rel + " needs one play button");
          }
        }
        await page.addScriptTag({path:axeScript});
        const audit = await page.evaluate(async () => window.axe.run(document, {runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}));
        assert.deepEqual(audit.violations.map(v=>v.id), [], "Accessibility violations on " + rel + " " + width);
        assert.deepEqual(failures.filter(f => !/goatcounter|gc\.zgo/i.test(f)), [], "page errors on " + rel + ": " + failures.join("; "));
        await page.close();
      }
    }
    for (const [width, height] of [[390, 844], [768, 1024], [1366, 768]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      const failures = [];
      page.on("pageerror", error => failures.push(error.message));
      page.on("console", msg => {
        if (msg.type() === "error") failures.push(msg.text());
      });
      await page.goto(siteOrigin + "/puzzles/", { waitUntil: "networkidle" });
      assert.equal(await page.title(), "Learn the Bible Through Puzzles | WEB Bible Out Loud");
      assert.equal(await page.locator("h1").innerText(), "Learn the Bible Through Puzzles");
      assert.ok(!(await page.title()).includes("Eden"), "Puzzles title must not use an Eden theme tag");
      await page.waitForSelector("#puzzle-grid .puzzle-cell");
      assert.equal(await page.evaluate(() => window.scrollY), 0, "Puzzles page should stay at the top on first load");
      assert.equal(await page.locator("#puzzle-play").isVisible(), true, "Featured puzzle should open");
      const gridBox = await page.locator("#puzzle-grid").boundingBox();
      assert.ok(gridBox && gridBox.y < height && gridBox.y + Math.min(gridBox.height, 80) > 0, "Crossword grid should be visible at the top of " + width + "x" + height);
      const howToBox = await page.locator("#how-to-play").boundingBox();
      assert.ok(howToBox && gridBox && howToBox.y > gridBox.y, "How to Play should sit below the crossword");
      assert.ok((await page.locator("#how-to-play").innerText()).includes("Pick a clue or square"), "How to Play cue missing");
      assert.equal(await page.locator("#puzzle-select option").count(), 30, "Switcher should list all 30 puzzles");
      assert.ok((await page.locator("#puzzle-select").innerText()).includes("Creation"));
      assert.ok((await page.locator("#puzzle-select").innerText()).includes("Psalm 23"));
      assert.ok((await page.locator("#puzzle-select").innerText()).includes("Psalm 1"));
      assert.ok((await page.locator("#puzzle-select").innerText()).includes("1 Corinthians 13"));
      assert.equal(await page.locator(".puzzle-card").count(), 30, "Catalog should list all 30 puzzles");
      assert.ok((await page.locator("#puzzle-browse").innerText()).includes("Quick Starters (Phone Friendly)"));
      assert.ok((await page.locator("#puzzle-browse").innerText()).includes("Full Bible Sections"));
      assert.ok((await page.locator(".puzzle-card").allInnerTexts()).join(" ").includes("Starter: Psalm 23"));
      assert.ok((await page.locator(".puzzle-card").allInnerTexts()).join(" ").includes("Full Section: 1 Corinthians 13"));
      assert.ok(parseFloat(await page.locator(".puzzles-lead").evaluate(n => getComputedStyle(n).fontSize)) >= 16, "Lead text should stay at least 16px");
      assert.ok(parseFloat(await page.locator("#puzzle-select").evaluate(n => getComputedStyle(n).fontSize)) >= 16, "Switcher select should stay at least 16px");
      assert.ok((await page.locator("#active-clue-label").innerText()).match(/^\d+ (Across|Down)$/), "Active clue needs a full direction name");
      assert.ok((await page.locator("#active-clue-ref").innerText()).startsWith("Genesis "), "Active clue needs the full book name");
      assert.equal(await page.locator(".clue-chapter").allInnerTexts().then(t => t.join("|")), "Genesis 1|Genesis 2");
      const firstClue = await page.locator(".clue-item").first().innerText();
      assert.ok(/^\d+ (Across|Down)/.test(firstClue), "Clues must use full direction names");
      assert.ok(firstClue.includes("Genesis "), "Clues must use the full book name");
      assert.ok(!/\bGen\b/.test(firstClue) && !/\b\d+[AD]\b/.test(firstClue), "Clues must not use abbreviations");
      assert.equal(await page.locator(".clue-item").count(), 34);
      if (width <= 700) {
        assert.equal(await page.locator("#phone-banner").isVisible(), true, "Large Creation grid should show the phone banner");
      }
      await page.locator("#answer-input").fill("BEGINNING");
      await page.locator("[data-action='reveal-letter']").click();
      await page.locator("[data-action='toggle-auto-check']").click();
      assert.equal(await page.locator("#auto-check-toggle").getAttribute("aria-pressed"), "true");
      page.once("dialog", dialog => dialog.accept());
      await page.locator("[data-action='restart']").click();
      assert.ok((await page.locator("#puzzle-status").innerText()).toLowerCase().includes("reset"));
      await page.locator(".puzzle-card[data-open-puzzle='poc-psalm-23-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 6);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Psalm 23");
      assert.ok((await page.locator("#active-clue-ref").innerText()).startsWith("Psalm 23:"));
      await page.locator(".puzzle-card[data-open-puzzle='poc-1-corinthians-13-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 12);
      assert.equal(await page.locator(".clue-chapter").innerText(), "1 Corinthians 13");
      await page.selectOption("#puzzle-select", "starter-psalm-1-v1");
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 6);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Psalm 1");
      assert.ok((await page.locator("#active-clue-ref").innerText()).startsWith("Psalm 1:"));
      await page.locator(".puzzle-card[data-open-puzzle='starter-proverbs-3-1-12-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 12);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Proverbs 3");
      await page.locator(".puzzle-card[data-open-puzzle='section-genesis-6-8-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 32);
      assert.equal(await page.locator(".clue-chapter").allInnerTexts().then(t => t.join("|")), "Genesis 6|Genesis 7|Genesis 8");
      await page.locator(".puzzle-card[data-open-puzzle='section-exodus-20-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 20);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Exodus 20");
      await page.locator(".puzzle-card[data-open-puzzle='section-john-3-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 28);
      assert.equal(await page.locator(".clue-chapter").innerText(), "John 3");
      await page.selectOption("#puzzle-select", "starter-luke-2-birth-of-jesus-v1");
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 11);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Luke 2");
      assert.ok((await page.locator("#active-clue-ref").innerText()).startsWith("Luke 2:"));
      await page.locator(".puzzle-card[data-open-puzzle='starter-luke-10-good-samaritan-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 9);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Luke 10");
      await page.locator(".puzzle-card[data-open-puzzle='section-genesis-22-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 15);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Genesis 22");
      await page.locator(".puzzle-card[data-open-puzzle='section-1-samuel-17-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 27);
      assert.equal(await page.locator(".clue-chapter").innerText(), "1 Samuel 17");
      await page.locator(".puzzle-card[data-open-puzzle='section-daniel-6-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 18);
      assert.equal(await page.locator(".clue-chapter").innerText(), "Daniel 6");
      await page.locator(".puzzle-card[data-open-puzzle='section-john-11-lazarus-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 13);
      assert.equal(await page.locator(".clue-chapter").innerText(), "John 11");
      await page.locator(".puzzle-card[data-open-puzzle='section-john-20-v1']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 14);
      assert.equal(await page.locator(".clue-chapter").innerText(), "John 20");
      await page.locator("#puzzle-select").focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector("#puzzle-select").value !== "section-john-3-v1");
      await page.locator(".puzzle-card[data-open-puzzle='genesis-1-2-v3r2']").click();
      await page.waitForFunction(() => document.querySelectorAll(".clue-item").length === 34);
      assert.ok((await page.locator("a[href='" + SUPPORT_URL + "']").count()) >= 1, "Puzzles page needs Buy Me a Coffee");
      assert.ok((await page.locator("a[href='/merch/']").count()) >= 1, "Puzzles page needs the Merch link");
      assert.ok((await page.locator("a[href='https://www.youtube.com/@WEBBibleOutLoud?sub_confirmation=1']").count()) >= 1);
      assert.equal(await page.locator("a[href='https://youtu.be/P4Pv-9XiHW4']").count(), 1);
      assert.ok(!(await page.content()).includes("cc_load_policy=1"));
      await page.locator("#active-clue-box").scrollIntoViewIfNeeded();
      await page.addScriptTag({path:axeScript});
      const audit = await page.evaluate(async () => window.axe.run(document, {runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}}));
      assert.deepEqual(audit.violations.map(v=>v.id), [], "Accessibility violations on puzzles " + width + "x" + height);
      assert.deepEqual(failures.filter(f => !/goatcounter|gc\.zgo|googletagmanager|google-analytics/i.test(f)), [], "page errors on puzzles: " + failures.join("; "));
      await page.close();
    }
    console.log("PASS: sections " + expectedSections.join(" → ") + "; " + passages.length + " stories, " + books.length + " complete books, " + sleep.length + " For Sleep, " + featured.length + " featured merch items, " + merch.products.length + " merch-page items, one Shorts button, one support link, axe WCAG across 4 viewports, plus " + (slugs.length + 3) + " merch/book/sleep pages and the puzzles page");
  } finally {
    if (siteServer) siteServer.close();
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
