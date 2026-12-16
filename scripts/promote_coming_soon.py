#!/usr/bin/env python3
"""Promote "coming_soon" catalog entries once their YouTube video is public.

Run by .github/workflows/promote-coming-soon.yml every 30 minutes (and manually).
Reads the channel's public RSS feed (no API key). For each data/videos.json entry with
"status": "coming_soon":
  (a) if it has "pending_id", that ID is public only when it appears in the public RSS feed
      AND YouTube oEmbed returns 200 (oEmbed alone also returns 200 for Unlisted videos,
      so the feed check is what proves Public);
  (b) otherwise it is matched by book and kind against feed titles, strictly:
      For Sleep  = "<Book> for Sleep — Voice Only, Black Screen | ..."
      Full Book  = "<Book> 1–N | Full Book Read Aloud | ..." or "<Book> | Full Book Read Aloud | ..."
      Shorts (#Shorts) and long-form stories never match.
A match fills in the ID (url, title, publishedAt; data/books.json videoId for a Full Book),
drops "status" and "pending_id", reruns scripts/render-videos.cjs and the site checks.
Also (added Dec 15, 2026): any public Full Book, For Sleep or Greatest Story ("Audio Bible With Text")
in the RSS feed that is not in the catalog and has no coming-soon placeholder is ADDED, so books that
were never given a coming-soon card (e.g. 2 Kings, Dec 15) still reach the site the same day. A new Full
Book gets its data/books.json entry (summary and chapter markers from its published description, which
the feed includes) and so its /books/<slug>/ page. A book that is already on the site with a different
video is never replaced automatically. Shorts are left to the weekly update.
Writes nothing when nothing changed. Exit 0 = ran fine (changed or not); the workflow commits only
when git shows a change.
"""
import json, re, subprocess, sys, urllib.request, urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FEED = "https://www.youtube.com/feeds/videos.xml?channel_id=UCrttQ_ODXcMAGSezTekhzzA"
CHANNEL = "https://www.youtube.com/@WEBBibleOutLoud?sub_confirmation=1"

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "webbibleoutloud-site-promote/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode("utf-8")

def feed_entries():
    status, xml = get(FEED)
    if status != 200:
        raise SystemExit(f"RSS feed HTTP {status}")
    out = []
    for block in re.findall(r"<entry>(.*?)</entry>", xml, re.S):
        vid = re.search(r"<yt:videoId>([^<]+)</yt:videoId>", block)
        title = re.search(r"<title>([^<]+)</title>", block)
        pub = re.search(r"<published>([^<]+)</published>", block)
        if vid and title and pub:
            t = title.group(1).replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">")
            out.append({"id": vid.group(1), "title": t, "published": pub.group(1)})
    if not out:
        raise SystemExit("RSS feed had no entries; refusing to act")
    return out

def oembed_ok(vid):
    try:
        status, _ = get(f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json")
        return status == 200
    except urllib.error.HTTPError:
        return False

def is_sleep(e):
    return re.search(r"\bfor Sleep\b", e["title"]) is not None

def title_matches(book, sleep, title):
    if "#Shorts" in title:
        return False
    b = re.escape(book)
    if sleep:
        return re.match(rf"^{b} for Sleep — Voice Only, Black Screen \|", title) is not None
    if re.search(r"\bfor Sleep\b", title):
        return False
    return (re.match(rf"^{b} 1–\d+ \| Full Book Read Aloud \|", title) is not None
            or re.match(rf"^{b} \| Full Book Read Aloud \|", title) is not None)

def iso_utc(ts):
    # feed gives e.g. 2026-12-13T12:00:06+00:00; catalog uses ...Z
    return re.sub(r"\+00:00$", "Z", ts)


def feed_entries_full():
    status, xml = get(FEED)
    if status != 200:
        raise SystemExit(f"RSS feed HTTP {status}")
    out = feed_entries()
    desc = {}
    for block in re.findall(r"<entry>(.*?)</entry>", xml, re.S):
        vid = re.search(r"<yt:videoId>([^<]+)</yt:videoId>", block)
        d = re.search(r"<media:description>(.*?)</media:description>", block, re.S)
        if vid:
            import html as _h
            desc[vid.group(1)] = _h.unescape(d.group(1)) if d else ""
    for e in out:
        e["description"] = desc.get(e["id"], "")
    return out


def duration_seconds(vid):
    try:
        _, page = get(f"https://www.youtube.com/watch?v={vid}")
        m = re.search(r'"lengthSeconds":"(\d+)"', page)
        return int(m.group(1)) if m else None
    except Exception:
        return None


def _secs(t):
    p = [int(x) for x in t.split(":")]
    return p[0] * 3600 + p[1] * 60 + p[2] if len(p) == 3 else p[0] * 60 + p[1]


def book_meta_from_description(book, vid, description):
    """Summary (ours, not scripture) and chapter markers exactly as published in the video description."""
    m = re.search(r"Summary \(not scripture\):\s*(.+)", description)
    summary = m.group(1).strip() if m else f"The whole book of {book} read aloud from the World English Bible."
    chapters = []
    if "Chapters:" in description:
        for line in description.split("Chapters:", 1)[1].splitlines():
            c = re.match(r"\s*((?:\d+:)?\d+:\d\d)\s+(\S.*?)\s*$", line)
            if c:
                chapters.append({"t": _secs(c.group(1)), "label": c.group(2)})
            elif chapters or (line.strip() and not line.strip().startswith("0:00")):
                break
    meta = {"bibleBook": book, "slug": book.lower().replace(" ", "-"), "videoId": vid, "summary": summary}
    dur = duration_seconds(vid)
    if dur:
        meta["durationSeconds"] = dur
    meta["chapters"] = chapters
    return meta


def add_new_public(videos, books):
    """Add public Full Books, For Sleep readings and Greatest Stories that are in the channel's
    public RSS feed but not yet in the catalog and have no coming-soon placeholder."""
    order = json.loads((ROOT / "data/bible-order.json").read_text(encoding="utf-8"))["books"]
    by_len = sorted(order, key=len, reverse=True)
    known = {e["url"].rsplit("/", 1)[1] for e in videos["videos"] if e.get("status") != "coming_soon"}
    known |= {e["pending_id"] for e in videos["videos"] if e.get("pending_id")}
    feed = feed_entries_full()
    added = []
    for f in feed:
        t = f["title"]
        if f["id"] in known or "#Shorts" in t:
            continue
        sleep = re.search(r"\bfor Sleep\b", t) is not None
        full = "Full Book Read Aloud" in t and not sleep
        story = (not sleep and not full) and "Audio Bible With Text" in t
        if not (sleep or full or story):
            continue
        book = next((b for b in by_len if t.startswith(b + " ") or t.startswith(b + "–")), None)
        if book is None and t.startswith("Psalm "):
            book = "Psalms"
        if book is None:
            print(f"skip: cannot tell the Bible book of {f['id']} {t!r}")
            continue
        if full or sleep:
            if not title_matches(book, sleep, t):
                print(f"skip: {f['id']} {t!r} does not match the {book} title pattern")
                continue
            same = [e for e in videos["videos"] if e.get("scope") == "book" and e.get("bibleBook") == book
                    and is_sleep(e) == sleep]
            if same:
                print(f"skip: {book} {'fs' if sleep else 'fb'} already on the site ({same[0]['url']}); {f['id']} left for a manual swap")
                continue
        if not oembed_ok(f["id"]):
            continue
        ref = re.match(re.escape(book) + r"\s+(\d+)(?:\s*[:.]\s*(\d+))?", t) or re.match(r"Psalm\s+(\d+)", t)
        chapter = int(ref.group(1)) if ref else 1
        verse = int(ref.group(2)) if ref and ref.lastindex and ref.lastindex >= 2 and ref.group(2) else 1
        entry = {"title": t, "url": "https://youtu.be/" + f["id"], "type": "long",
                 "publishedAt": iso_utc(f["published"]), "bibleBook": book,
                 "chapter": chapter, "verse": verse, "scope": "book" if (full or sleep) else "passage"}
        if full:
            meta = [m for m in books["books"] if m["bibleBook"] == book]
            if meta:
                meta[0]["videoId"] = f["id"]
            else:
                books["books"].append(book_meta_from_description(book, f["id"], f["description"]))
        videos["videos"].append(entry)
        known.add(f["id"])
        added.append(f"{book} {'fs' if sleep else 'fb' if full else 'story'}: {f['id']}")
    return added


def main():
    vpath, bpath = ROOT / "data/videos.json", ROOT / "data/books.json"
    videos = json.loads(vpath.read_text(encoding="utf-8"))
    books = json.loads(bpath.read_text(encoding="utf-8"))
    pending = [e for e in videos["videos"] if e.get("status") == "coming_soon"]
    if not pending:
        print("No coming-soon entries.")
    feed = feed_entries() if pending else []
    by_id = {f["id"]: f for f in feed}
    used = {e["url"].rsplit("/", 1)[1] for e in videos["videos"] if e.get("status") != "coming_soon"}
    promoted = []
    for e in pending:
        sleep = is_sleep(e)
        kind = "fs" if sleep else "fb"
        hit = None
        if e.get("pending_id"):
            pid = e["pending_id"]
            if pid in by_id and oembed_ok(pid):
                hit = by_id[pid]
            else:
                print(f"waiting: {e['bibleBook']} {kind} pending {pid} is not public yet")
        else:
            cands = [f for f in feed if f["id"] not in used and title_matches(e["bibleBook"], sleep, f["title"])]
            if len(cands) == 1 and oembed_ok(cands[0]["id"]):
                hit = cands[0]
            elif len(cands) > 1:
                print(f"skip: {e['bibleBook']} {kind} has {len(cands)} feed matches; leaving for a manual swap")
            else:
                print(f"waiting: {e['bibleBook']} {kind} has no public match in the feed")
        if not hit:
            continue
        old = e["url"].rsplit("/", 1)[1]
        e["url"] = "https://youtu.be/" + hit["id"]
        e["title"] = hit["title"]
        e["publishedAt"] = iso_utc(hit["published"])
        e.pop("status", None)
        e.pop("pending_id", None)
        used.add(hit["id"])
        if not sleep and e.get("scope") == "book":
            for m in books["books"]:
                if m["bibleBook"] == e["bibleBook"]:
                    m["videoId"] = hit["id"]
        promoted.append(f"{e['bibleBook']} {kind}: {old} -> {hit['id']}")
    added = add_new_public(videos, books)
    if not promoted and not added:
        print("Nothing changed.")
        return 0
    vpath.write_text(json.dumps(videos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    bpath.write_text(json.dumps(books, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    subprocess.run(["node", "scripts/render-videos.cjs"], cwd=ROOT, check=True)
    subprocess.run(["node", "scripts/render-videos.cjs", "--check"], cwd=ROOT, check=True)
    subprocess.run([sys.executable, "scripts/verify_site.py"], cwd=ROOT, check=True)
    if promoted:
        print("Promoted: " + "; ".join(promoted))
    if added:
        print("Added newly public: " + "; ".join(added))
    return 0

if __name__ == "__main__":
    sys.exit(main())
