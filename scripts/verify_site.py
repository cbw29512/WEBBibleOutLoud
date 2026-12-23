#!/usr/bin/env python3
"""Protect site links, privacy, generated story and Full Book cards, and Netlify settings."""
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
HOME = "https://webbibleoutloud.com/"
SHORTS = "https://www.youtube.com/@webbibleoutloud/shorts"
# Section order and Bible order both come from data, so this test fails whenever the
# generated HTML stops matching the catalog instead of encoding an order of its own.
LAYOUT = json.loads((ROOT / "data/home-layout.json").read_text(encoding="utf-8"))
CANONICAL_BOOKS = json.loads((ROOT / "data/bible-order.json").read_text(encoding="utf-8"))["books"]
SUPPORT = LAYOUT["supportUrl"]
EXPECTED_SECTIONS = [s["id"] for s in LAYOUT["sections"]]

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.images = []
        self.scripts = []
        self.canonicals = []
        self.videos = []
        self.story_hrefs = []
        self.book_hrefs = []
        self.capture = None
        self.text = []
    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "a" and d.get("href"):
            self.links.append(d["href"])
            classes = d.get("class", "").split()
            if "vid" in classes:
                self.videos.append(d["href"])
                if d.get("data-scope") == "passage":
                    self.story_hrefs.append(d["href"])
                if d.get("data-scope") == "book":
                    self.book_hrefs.append(d["href"])
            if d.get("id") == "shorts-button":
                self.capture = "shorts"
        if tag == "img" and d.get("src"):
            self.images.append(d["src"])
        if tag == "script" and d.get("src"):
            self.scripts.append(d["src"])
        if tag == "link" and d.get("rel") == "canonical":
            self.canonicals.append(d["href"])
    def handle_data(self, data):
        if self.capture == "shorts":
            self.text.append(data)
    def handle_endtag(self, tag):
        if tag == "a" and self.capture == "shorts":
            self.capture = None

html = (SITE / "index.html").read_text(encoding="utf-8")
privacy = (SITE / "privacy.html").read_text(encoding="utf-8")
headers = (SITE / "_headers").read_text(encoding="utf-8")
robots = (SITE / "robots.txt").read_text(encoding="utf-8")
sitemap = (SITE / "sitemap.xml").read_text(encoding="utf-8")
config = (ROOT / "netlify.toml").read_text(encoding="utf-8")
css = (SITE / "styles.css").read_text(encoding="utf-8")
data = json.loads((ROOT / "data/videos.json").read_text(encoding="utf-8"))
merch = json.loads((ROOT / "data/merch.json").read_text(encoding="utf-8"))
featured_ids = merch["featuredIds"]
by_id = {item["id"]: item for item in merch["products"]}
featured = [by_id[i] for i in featured_ids]
page = Page()
page.feed(html)
# Coming-soon For Sleep cards all link to the channel, so that one href may repeat.
CHANNEL_SOON = "https://www.youtube.com/@WEBBibleOutLoud?sub_confirmation=1"
errors = []
def verify(condition, issue):
    if not condition:
        errors.append(issue)

shorts = [x for x in data["videos"] if x["type"] == "short"]
readings = [x for x in data["videos"] if x["type"] == "long"]
is_sleep = lambda x: re.search(r"\bfor Sleep\b", x["title"]) is not None
sleep = [x for x in readings if is_sleep(x)]
books = [x for x in readings if x.get("scope") == "book" and not is_sleep(x)]
passages = [x for x in readings if x.get("scope") == "passage" and not is_sleep(x)]
book_page = lambda x: "/books/" + x["bibleBook"].lower().replace(" ", "-") + "/"

verify('id="hero-title">Scripture,' in html and 'class="brand-title">Bible Out Loud' in html, "missing site heading or branding")
verify(page.canonicals == [HOME], "incorrect canonical homepage")
verify('name="description"' in html and 'property="og:image"' in html and 'name="twitter:card"' in html,
       "SEO metadata or social preview missing")
verify('id="full-books-schema"' in html and 'id="stories-schema"' in html and 'id="for-sleep-schema"' in html,
       "structured data missing")
verify('href="favicon.svg"' in html and (SITE / "favicon.svg").exists(), "favicon missing")
verify('<a class="brand" href="/">' in html, "brand link should use its visible text for accessibility")
verify(len(shorts) >= 1 and len(books) >= 1 and len(passages) >= 1, "catalog must still include Shorts, books, and passages")
verify(len(shorts) + len(readings) == len(data["videos"]), "catalog types do not add up")
verify(all("Full Book" in x["title"] for x in books), "full books must have all chapters")
verify(all("Full Book" not in x["title"] for x in passages), "chapter readings mislabeled as books")
verify(html.count('data-scope="book"') == len(books), "Full Book card count does not match the catalog")
verify(html.count('data-scope="passage"') == len(passages), "story card count does not match the catalog")
verify(html.count('data-scope="sleep"') == len(sleep), "For Sleep card count does not match the catalog")
verify(len(page.videos) == len(books) + len(passages) + len(sleep), "only stories, Full Books and For Sleep should be rendered as cards")
verify(set(page.story_hrefs) == {x["url"] for x in passages}, "story links differ from longer passages in JSON")
verify(set(page.book_hrefs) == {book_page(x) for x in books}, "Full Book cards must open their on-site book pages")
for x in books:
    bp = (SITE / book_page(x).strip("/") / "index.html")
    verify(bp.exists(), "missing book page " + book_page(x))
    if bp.exists():
        t = bp.read_text(encoding="utf-8")
        verify(x["title"] in t and (x.get("status") == "coming_soon" or x["url"] in t) and 'rel="canonical" href="' + HOME + book_page(x).lstrip("/") + '"' in t, "book page title/link/canonical wrong: " + book_page(x))
        verify(HOME + book_page(x).lstrip("/") in sitemap, "book page missing from sitemap: " + book_page(x))
verify((SITE / "sleep/index.html").exists() and all((CHANNEL_SOON in (SITE / "sleep/index.html").read_text(encoding="utf-8")) if x.get("status") == "coming_soon" else x["url"] in (SITE / "sleep/index.html").read_text(encoding="utf-8") for x in sleep), "For Sleep page missing a sleep video")
verify("https://www.youtube.com/playlist?list=PLF5WA__O4zfE" in (SITE / "sleep/index.html").read_text(encoding="utf-8"), "For Sleep page missing the For Sleep playlist")
books_index = (SITE / "books/index.html").read_text(encoding="utf-8")
sleep_index = (SITE / "sleep/index.html").read_text(encoding="utf-8")
verify("frame-src https://www.youtube-nocookie.com" in headers, "book-page player needs frame-src youtube-nocookie")
verify(len([u for u in page.videos if u != CHANNEL_SOON]) == len(set(u for u in page.videos if u != CHANNEL_SOON)), "duplicate video cards")
verify(all("/shorts/" not in url for url in page.videos), "Shorts must not be rendered as cards")
verify('data-type="short"' not in html and 'data-filter="short"' not in html, "Shorts filter or Shorts cards still present")
verify('id="video-search"' not in html and 'id="load-more"' not in html, "old library search or load-more controls still present")
# The hero shows a static promise line instead of the old "N of 66" counter and progress bar (Dec 13, 2026).
PROMISE_LINE = "All 66 books of the Bible, read aloud word for word. New books added every week."
stats_block = re.search(r"<!-- VIDEO_STATS_START -->(.*)<!-- VIDEO_STATS_END -->", html, re.S)
stats_text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", stats_block.group(1))).strip() if stats_block else ""
verify(stats_text == PROMISE_LINE, "hero must show the static promise line, got: " + stats_text)
verify("of 66" not in html and "bible-progress-bar" not in html, "the old N of 66 counter or progress bar is still on the homepage")
verify('class="metrics"' not in html and "shop picks" not in html, "the old four-count hero strip must be gone")
verify(html.count('id="shorts-button"') == 1, "expected one Shorts button")
verify(html.count(SHORTS) == 1, "Shorts button URL missing or duplicated")
verify("".join(page.text).strip() == "Watch the Shorts on YouTube", "Shorts button text is wrong")
verify(html.count(SUPPORT) == 1, "expected exactly one Buy Me a Coffee button")
for required in [
    "https://www.youtube.com/@WEBBibleOutLoud?sub_confirmation=1",
    "https://www.tiktok.com/@webbibleoutloud",
    "https://www.instagram.com/webbibleoutloud/",
    "https://www.facebook.com/people/WEB-Bible-Out-Loud/61595111923682/",
    "https://web-bible-out-loud.printify.me",
]:
    verify(required in page.links or required.rstrip("/") in [x.rstrip("/") for x in page.links], "missing profile or shop link: " + required)
# Every channel link ends ?sub_confirmation=1 (Chris, Dec 13 2026): no bare https://www.youtube.com/@WEBBibleOutLoud anywhere in the published pages.
for _page in sorted(SITE.rglob("*.html")):
    _bare = re.findall(r'https://www\.youtube\.com/@WEBBibleOutLoud(?![A-Za-z0-9_/?]|\?sub_confirmation=1)', _page.read_text(encoding="utf-8"))
    verify(not _bare, "bare channel link without ?sub_confirmation=1 in " + str(_page.relative_to(SITE)))
product_urls = [p["url"] for p in featured]
verify(all(url in page.links for url in product_urls), "published merch product missing from the shop section")
verify(len([x for x in page.links if "printify.me/product/" in x]) == len(product_urls), "shop product links do not match featured merch items")
verify(any(x.rstrip("/") == merch["shopUrl"].rstrip("/") for x in page.links), "full shop link missing")
verify("buymeacoffee" not in json.dumps(merch).lower(), "Buy Me a Coffee must not be added to merch.json")

def scripture_key(item):
    return (CANONICAL_BOOKS.index(item["bibleBook"]), item["chapter"], item["verse"],
            0 if item.get("scope") == "book" else 1, item["publishedAt"])
ordered_books = sorted(books, key=scripture_key)
ordered_passages = sorted(passages, key=scripture_key)
ordered_sleep = sorted(sleep, key=scripture_key)

# Homepage sections are generated in the order declared in data/home-layout.json.
sections = {m.group(1): m.group(2)
            for m in re.finditer(r'<section id="([^"]+)"[^>]*data-home-section="[^"]*"(.*?)</section>', html, re.S)}
rendered_order = re.findall(r'data-home-section="([^"]+)"', html)
verify(rendered_order == EXPECTED_SECTIONS,
       "homepage sections must be rendered in data/home-layout.json order, got " + " → ".join(rendered_order))
verify("<!-- HOME_SECTIONS_START -->" in html, "homepage section render marker missing")

def card_hrefs(section_id):
    block = sections.get(section_id, "")
    return [m.group(1) for m in re.finditer(r'<a class="vid"[^>]*?href="([^"]+)"', block)]
verify(card_hrefs("stories") == [x["url"] for x in ordered_passages],
       "Greatest Stories Ever Told must appear in canonical Bible order")
verify(card_hrefs("books") == [book_page(x) for x in ordered_books],
       "Full Books must appear in canonical Bible order")
verify(card_hrefs("sleep") == [CHANNEL_SOON if x.get("status") == "coming_soon" else x["url"] for x in ordered_sleep],
       "For Sleep must appear in canonical Bible order")

# Merch stays free of the donation link; the one support link lives in its own last section.
verify(SUPPORT not in sections.get("shop", ""), "Buy Me a Coffee must not appear inside the merch section")

# The merch section is a short featured selection shown with real storefront photos. Every card
# carries one product photo and opens that product's own page on the Printify storefront.
# Prices and the full live catalog belong on /merch/, not in #shop.
shop = sections.get("shop", "")
shop_cards = re.findall(r'<a class="product"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', shop, re.S)
verify(2 <= len(featured) <= 8, "the homepage shows a few featured products, not the whole catalog")
verify(2 <= len(merch["products"]) <= 100, "the merch page lists the live catalog")
verify([href for href, _ in shop_cards] == [p["url"] for p in featured],
       "merch cards must link to each featured product's storefront page, in featuredIds order")
verify(shop.count("<img ") == len(featured), "every merch card needs exactly one product photo")
for (_, inner), product in zip(shop_cards, featured):
    tag = re.search(r"<img ([^>]*)>", inner)
    img = dict(re.findall(r'([a-z-]+)="([^"]*)"', tag.group(1))) if tag else {}
    verify(img.get("src") == product["imageFallback"], "merch card photo missing: " + product["name"])
    verify(img.get("alt") == product["name"], "merch photo alt text must be the product title: " + product["name"])
    verify(img.get("loading") == "lazy" and img.get("decoding") == "async",
           "merch photos must be lazy-loaded: " + product["name"])
    verify(img.get("width") == str(product["imageWidth"]) and img.get("height") == str(product["imageHeight"]),
           "merch photos need width and height so nothing shifts: " + product["name"])
    verify('<source srcset="' + product["image"] + '" type="image/webp">' in inner,
           "merch card needs a WebP source with a fallback: " + product["name"])
    verify(product["storefrontTitle"] in (product["name"], product["name"] + " | WEB Bible Out Loud"),
           "merch card titles must come from the storefront: " + product["name"])
    for key in ("image", "imageFallback"):
        asset = SITE / product[key]
        verify(asset.exists(), "merch image missing, run scripts/fetch-merch-images.py: " + product[key])
        verify(not asset.exists() or asset.stat().st_size <= 160_000, "merch image is too heavy: " + product[key])
verify('class="shop-cta" href="' + merch["shopUrl"] + '"' in shop and merch["shopLinkLabel"] in shop,
       "the merch section needs a prominent link to the whole storefront")
verify("$" not in re.sub(r"<[^>]+>", " ", shop), "merch cards must not show prices")
verify(merch["merchPageUrl"] in shop and merch["merchPageLinkLabel"] in shop, "homepage shop section needs a link to the merch page")
verify('href="/merch/"' in html and "Christmas sale" in html, "homepage needs a Christmas sale link to the merch page")

merch_page = (SITE / "merch/index.html").read_text(encoding="utf-8")
sale = merch["sale"]
verify(merch_page.count('class="product"') == len(merch["products"]), "merch page must list every live product")
verify([m.group(1) for m in re.finditer(r'<a class="product"[^>]*href="([^"]+)"', merch_page)]
       == [p["url"] for p in merch["products"]], "merch page cards must follow merch.json order (newest first)")
verify(sale["headline"] in merch_page and sale["subline"] in merch_page, "merch page missing the approved sale headline or subline")
verify("“" + sale["verse"] + "”" in merch_page and sale["verseRef"] in merch_page, "merch page missing the approved Luke 2:10 line")
verify(sale["announcement"] in merch_page, "merch page missing the approved sale announcement")
if sale.get("pricesLive"):
    for row in sale["prices"]:
        verify(row["item"] in merch_page and f'${row["was"]:.2f}' in merch_page and f'${row["now"]:.2f}' in merch_page,
               "merch page missing a live sale price: " + row["item"])
    for product in merch["products"]:
        verify(f'${product["price"]:.2f}' in merch_page and f'${product["priceWas"]:.2f}' in merch_page,
               "merch page missing sale or was-price for " + product["name"])
verify(not re.search(r"limited time|ends soon|while supplies|countdown|hurry", merch_page, re.I),
       "merch page must not use scarcity wording")
verify(HOME + "merch/" in sitemap, "merch page missing from sitemap")
verify(sections.get("support", "").count(SUPPORT) == 1, "the support section needs exactly one Buy Me a Coffee link")
verify(EXPECTED_SECTIONS[-1] == "support" and rendered_order[-1] == "support",
       "the support section belongs at the very bottom, after merch")

# /books/ and /sleep/ use the same Bible order as the matching homepage sections.
verify([m.group(1) for m in re.finditer(r'<a class="vid"[^>]*?href="([^"]+)"', books_index)]
       == [book_page(x) for x in ordered_books], "/books/ must list complete books in canonical Bible order")
verify([m.group(1) for m in re.finditer(r'<a class="vid"[^>]*?href="([^"]+)"', sleep_index)]
       == [CHANNEL_SOON if x.get("status") == "coming_soon" else x["url"] for x in ordered_sleep], "/sleep/ must list For Sleep readings in canonical Bible order")
for video in ordered_sleep:
    book_html = SITE / "books" / video["bibleBook"].lower().replace(" ", "-") / "index.html"
    if book_html.exists():
        verify(video["url"] in book_html.read_text(encoding="utf-8") or (video.get("status") == "coming_soon" and "for Sleep is coming soon" in book_html.read_text(encoding="utf-8")),
               "book page missing its For Sleep link: " + video["bibleBook"])

# Cards carry the Bible book, never a posting date.
card_meta = re.findall(r'<span class="vid-meta"><span>([^<]*)</span>', html)
verify(card_meta and all(x in CANONICAL_BOOKS for x in card_meta),
       "video cards must show the Bible book and no posting date")
for page_file in SITE.rglob("*.html"):
    text = page_file.read_text(encoding="utf-8")
    verify(not re.search(r'>\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s*\d{4}\s*<', text),
           "posting date shown on " + page_file.relative_to(SITE).as_posix())

for video in books + passages + sleep:
    verify(video["title"] in html, "missing exact public title: " + video["title"])
verify('id="book-picker"' not in html, "redundant full-book dropdown must stay removed")
verify("instagram.com/webbibleoutloud" in html and "facebook.com/people/WEB-Bible-Out-Loud/61595111923682" in html, "social profile links missing")
verify("GoatCounter" in privacy and "/privacy.html" in html, "privacy page or footer link missing")
verify("prefers-reduced-motion" in css and 'class="skip"' in html, "accessibility affordances missing")
verify("Content-Security-Policy:" in headers and "frame-ancestors 'none'" in headers, "baseline security policy missing")
verify("X-Content-Type-Options: nosniff" in headers, "sniffing protection missing")
verify("Sitemap: " + HOME + "sitemap.xml" in robots, "robots.txt points to wrong sitemap")
verify(HOME + "privacy.html" in sitemap and "<loc>" + HOME + "</loc>" in sitemap, "sitemap incomplete")
verify(HOME + "puzzles/" in sitemap, "puzzles page missing from sitemap")
verify('href="/puzzles/"' in html, "homepage needs a Puzzles navigation link")
puzzles_page = SITE / "puzzles/index.html"
verify(puzzles_page.exists(), "missing puzzles page")
if puzzles_page.exists():
    puzzles_html = puzzles_page.read_text(encoding="utf-8")
    verify("<title>Learn the Bible Through Puzzles | WEB Bible Out Loud</title>" in puzzles_html,
           "puzzles page title must name the section cleanly")
    verify("Eden" not in re.search(r"<title>(.*?)</title>", puzzles_html).group(1),
           "puzzles page title must not use an Eden theme tag")
    verify(SUPPORT in puzzles_html, "puzzles page needs the Buy Me a Coffee link")
    verify("/merch/" in puzzles_html, "puzzles page needs a Merch link")
    verify(CHANNEL_SOON in puzzles_html, "puzzles page needs the YouTube channel link")
    verify("https://youtu.be/P4Pv-9XiHW4" in puzzles_html, "puzzles page needs the Genesis reading link")
    verify("cc_load_policy=1" not in puzzles_html, "puzzles page must not force YouTube captions")
    verify((SITE / "data/puzzles/catalog.json").exists(), "published puzzle catalog missing")
    verify((SITE / "data/puzzles/genesis-1-2-v3r2.puzzle.json").exists(), "published Genesis puzzle missing")
    verify((SITE / "data/puzzles/genesis-1-2-v3r2.answer-key.json").exists(), "published Genesis answer key missing")
    verify((SITE / "data/puzzles/poc-psalm-23-v1.puzzle.json").exists(), "published Psalm 23 puzzle missing")
    verify((SITE / "data/puzzles/poc-psalm-23-v1.answer-key.json").exists(), "published Psalm 23 answer key missing")
    verify((SITE / "data/puzzles/poc-1-corinthians-13-v1.puzzle.json").exists(), "published 1 Corinthians 13 puzzle missing")
    verify((SITE / "data/puzzles/poc-1-corinthians-13-v1.answer-key.json").exists(), "published 1 Corinthians 13 answer key missing")
    puzzle_catalog = json.loads((SITE / "data/puzzles/catalog.json").read_text(encoding="utf-8"))
    verify(len(puzzle_catalog.get("puzzles", [])) == 30, "published puzzle catalog should list 30 playable puzzles")
    for puzzle_id in [
        "starter-psalm-1-v1", "starter-psalm-91-v1", "starter-psalm-100-v1", "starter-psalm-121-v1",
        "starter-proverbs-3-1-12-v1", "starter-matthew-6-lords-prayer-v1", "starter-romans-8-v1",
        "starter-philippians-4-4-13-v1", "starter-luke-2-birth-of-jesus-v1",
        "starter-luke-10-good-samaritan-v1", "starter-john-6-feeding-5000-v1",
        "section-genesis-3-v1", "section-genesis-6-8-v1",
        "section-exodus-20-v1", "section-matthew-5-v1", "section-john-3-v1",
        "section-genesis-22-v1", "section-genesis-37-v1", "section-exodus-3-v1",
        "section-exodus-14-v1", "section-joshua-6-v1", "section-1-samuel-17-v1",
        "section-daniel-6-v1", "section-jonah-1-4-v1", "section-luke-15-prodigal-son-v1",
        "section-john-11-lazarus-v1", "section-john-20-v1",
    ]:
        verify((SITE / "data/puzzles" / (puzzle_id + ".puzzle.json")).exists(), "published puzzle missing: " + puzzle_id)
        verify((SITE / "data/puzzles" / (puzzle_id + ".answer-key.json")).exists(), "published answer key missing: " + puzzle_id)
    verify('id="puzzle-select"' in puzzles_html, "puzzles page needs the compact puzzle dropdown")
    verify("How to Play" in puzzles_html or "how-to-play" in puzzles_html, "puzzles page needs the How to Play cue")
    verify('id="puzzle-switcher"' in puzzles_html, "puzzles page needs the compact puzzle switcher")
    verify(puzzles_html.find('id="puzzle-switcher"') < puzzles_html.find('id="active-clue-box"') < puzzles_html.find('id="puzzle-grid"') < puzzles_html.find('id="how-to-play"'),
           "puzzles page should show the switcher, active clue, and grid before How to Play")
    verify("Type the Answer" in puzzles_html, "puzzles page needs the Type the Answer box")
    verify("Hint (1 Letter)" in puzzles_html and "Auto-Check" in puzzles_html, "puzzles page needs plain-English hint and Auto-Check controls")
    puzzle_page = Page()
    puzzle_page.feed(puzzles_html)
    for link in puzzle_page.links:
        if link.startswith("/") and not link.startswith("//"):
            path = link.split("#", 1)[0].split("?", 1)[0]
            target = SITE / (path.lstrip("/") or "index.html")
            verify(target.exists(), "missing puzzles internal link: " + link)
verify('publish = "site"' in config and 'command = "node scripts/render-videos.cjs"' in config,
       "Git-based Netlify build or publish settings wrong")
verify(all("<!-- " + m + "_START -->" in html for m in
           ["OG_IMAGE", "HERO_VIDEO", "VIDEO_STATS", "HOME_SECTIONS", "FULL_BOOKS_SCHEMA", "STORIES_SCHEMA", "FOR_SLEEP_SCHEMA", "SALE_LINK"]),
       "render markers missing")
verify('src="library.js"' not in html, "old library filter script should not be loaded")
for link in page.links:
    if link.startswith("/") and not link.startswith("//"):
        verify((SITE / (link.lstrip("/") or "index.html")).exists(), "missing internal link: " + link)
if errors:
    print("WEB Bible Out Loud audit failed:\n" + "\n".join(" - " + e for e in errors), file=sys.stderr)
    sys.exit(1)
print("PASS: " + str(len(passages)) + " stories, " + str(len(books)) + " complete books, " + str(len(sleep)) + " For Sleep, " + str(len(featured)) + " featured merch items, " + str(len(merch["products"])) + " merch-page items, one Shorts button, one support link, privacy, security and Netlify configuration")
