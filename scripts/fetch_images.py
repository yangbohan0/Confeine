#!/usr/bin/env python3
"""Find each conference's promotional image and save it to data/images.json.

For every conference website in data/conferences.json, this reads the page's
share image: the Open Graph / Twitter card image that sites publish so that
link previews (WeChat, Slack, X ...) can show it. If a page has none, it
falls back to an <img> whose name or class marks it as a banner or hero.
Images are linked, not copied, and the site always links back to the
official page.

    python3 scripts/fetch_images.py              # only conferences not yet checked
    python3 scripts/fetch_images.py --refresh    # check everything again
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import ssl
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONF_PATH = os.path.join(ROOT, "data", "conferences.json")
OUT_PATH = os.path.join(ROOT, "data", "images.json")
UA = "Mozilla/5.0 (compatible; ConfeineBot/1.0; link preview)"
MAX_BYTES = 600_000
RETRY_AFTER_DAYS = 14

META_RE = re.compile(r"<meta\b[^>]*>", re.I)
ATTR_RE = re.compile(r'([a-zA-Z_:-]+)\s*=\s*("([^"]*)"|\'([^\']*)\'|([^\s>]+))')
IMG_RE = re.compile(r"<img\b[^>]*>", re.I)
BANNER_HINT = re.compile(r"banner|hero|header-bg|masthead|cover|poster|slider|carousel|venue|city", re.I)
BAD_HINT = re.compile(r"logo|icon|favicon|sponsor|avatar|badge|button|arrow|spinner|pixel|1x1|blank|\.svg", re.I)

CTX = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE") or None)


def attrs(tag: str) -> dict:
    out = {}
    for m in ATTR_RE.finditer(tag):
        out[m.group(1).lower()] = html.unescape(m.group(3) or m.group(4) or m.group(5) or "")
    return out


def fetch(url: str, timeout: float = 12):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*;q=0.5"})
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
        ctype = r.headers.get("Content-Type", "")
        body = r.read(MAX_BYTES)
        return r.geturl(), ctype, body


def find_image(page_url: str) -> dict:
    final, ctype, body = fetch(page_url)
    if "html" not in ctype and not body.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")):
        return {"status": "not-html"}
    text = body.decode("utf-8", "replace")
    head = text[: text.lower().find("</head>") + 7] if "</head>" in text.lower() else text[:200_000]
    candidates = []
    for tag in META_RE.findall(head):
        a = attrs(tag)
        key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
        if key in ("og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "image"):
            if a.get("content"):
                candidates.append(("og", a["content"]))
    for m in re.finditer(r'<link\b[^>]*rel=["\']image_src["\'][^>]*>', head, re.I):
        href = attrs(m.group(0)).get("href")
        if href:
            candidates.append(("og", href))
    if not candidates:
        for tag in IMG_RE.findall(text):
            a = attrs(tag)
            src = a.get("src") or a.get("data-src") or ""
            hint = " ".join([src, a.get("class", ""), a.get("id", ""), a.get("alt", "")])
            if src and BANNER_HINT.search(hint) and not BAD_HINT.search(hint):
                w = a.get("width", "")
                if w.isdigit() and int(w) < 400:
                    continue
                candidates.append(("banner", src))
                break
    for kind, src in candidates:
        src = src.strip()
        if src.startswith("data:") or BAD_HINT.search(src.split("?")[0].rsplit("/", 1)[-1]):
            continue
        url = urllib.parse.urljoin(final, src)
        if url.startswith("http://") and final.startswith("https://"):
            url = "https://" + url[7:]
        if url.startswith(("http://", "https://")):
            return {"status": "ok", "url": url, "kind": kind}
    return {"status": "none"}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--workers", type=int, default=24)
    args = ap.parse_args()

    confs = json.load(open(CONF_PATH, encoding="utf-8"))["conferences"]
    cache = {}
    if os.path.exists(OUT_PATH) and not args.refresh:
        cache = json.load(open(OUT_PATH, encoding="utf-8"))
    today = dt.date.today()

    def stale(entry):
        if not entry:
            return True
        if entry.get("status") == "ok":
            return False
        checked = dt.date.fromisoformat(entry.get("checked", "2000-01-01"))
        return (today - checked).days >= RETRY_AFTER_DAYS

    links = {}
    for c in confs:
        if c.get("link") and stale(cache.get(c["link"])):
            links[c["link"]] = True
    print(f"checking {len(links)} websites ({len(cache)} cached)", file=sys.stderr)

    def work(link):
        try:
            res = find_image(link)
        except Exception as e:  # network errors, bad TLS, timeouts
            res = {"status": "error", "error": type(e).__name__}
        res["checked"] = today.isoformat()
        return link, res

    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        for i, (link, res) in enumerate(ex.map(work, links), 1):
            cache[link] = res
            if i % 50 == 0:
                print(f"  {i}/{len(links)}", file=sys.stderr)

    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(dict(sorted(cache.items())), fh, ensure_ascii=False, indent=0)
        fh.write("\n")
    ok = sum(1 for c in confs if cache.get(c.get("link"), {}).get("status") == "ok")
    print(f"{ok}/{len(confs)} conferences have an image -> data/images.json", file=sys.stderr)


if __name__ == "__main__":
    main()
