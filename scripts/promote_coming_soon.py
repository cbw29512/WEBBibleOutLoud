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

def main():
    vpath, bpath = ROOT / "data/videos.json", ROOT / "data/books.json"
    videos = json.loads(vpath.read_text(encoding="utf-8"))
    books = json.loads(bpath.read_text(encoding="utf-8"))
    pending = [e for e in videos["videos"] if e.get("status") == "coming_soon"]
    if not pending:
        print("No coming-soon entries; nothing to do.")
        return 0
    feed = feed_entries()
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
    if not promoted:
        print("Nothing changed.")
        return 0
    vpath.write_text(json.dumps(videos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    bpath.write_text(json.dumps(books, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    subprocess.run(["node", "scripts/render-videos.cjs"], cwd=ROOT, check=True)
    subprocess.run(["node", "scripts/render-videos.cjs", "--check"], cwd=ROOT, check=True)
    subprocess.run([sys.executable, "scripts/verify_site.py"], cwd=ROOT, check=True)
    print("Promoted: " + "; ".join(promoted))
    return 0

if __name__ == "__main__":
    sys.exit(main())
