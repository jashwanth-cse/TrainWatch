"""Validate the static TrainWatch site before publishing it."""

import json
import re
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1] / "site"
BASE = "https://trainwatch.jashh.me/"
DOWNLOAD = "https://download.jashh.me"


class Page(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.h1 = 0
        self.lang: str | None = None
        self.viewport = False
        self.og_title = False
        self.og_description = False
        self.og_url: str | None = None
        self.main = 0
        self.header = 0
        self.footer = 0
        self.nav_labels: list[str | None] = []
        self.heading_levels: list[int] = []
        self.download_buttons: list[str | None] = []
        self.title = False
        self.description = False
        self.canonical: str | None = None
        self.references: list[str] = []
        self.images: list[dict[str, str | None]] = []

    def handle_starttag(self, tag: str, attr_pairs: list[tuple[str, str | None]]) -> None:
        attrs = dict(attr_pairs)
        if tag == "html":
            self.lang = attrs.get("lang")
        if tag == "h1":
            self.h1 += 1
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.heading_levels.append(int(tag[1]))
        elif tag == "main":
            self.main += 1
        elif tag == "header":
            self.header += 1
        elif tag == "footer":
            self.footer += 1
        elif tag == "nav":
            self.nav_labels.append(attrs.get("aria-label"))
        elif tag == "title":
            self.title = True
        elif tag == "meta" and attrs.get("name") == "description":
            self.description = bool(attrs.get("content"))
        elif tag == "meta" and attrs.get("name") == "viewport":
            self.viewport = bool(attrs.get("content"))
        elif tag == "meta" and attrs.get("property") == "og:title":
            self.og_title = bool(attrs.get("content"))
        elif tag == "meta" and attrs.get("property") == "og:description":
            self.og_description = bool(attrs.get("content"))
        elif tag == "meta" and attrs.get("property") == "og:url":
            self.og_url = attrs.get("content")
        elif tag == "link" and attrs.get("rel") == "canonical":
            self.canonical = attrs.get("href")
        href = attrs.get("href")
        src = attrs.get("src")
        if tag in {"a", "link"} and href:
            self.references.append(href)
        if tag == "a" and "button" in (attrs.get("class") or "").split():
            self.download_buttons.append(href)
        if tag in {"img", "script"} and src:
            self.references.append(src)
        if tag == "img":
            self.images.append(attrs)


def main() -> None:
    errors: list[str] = []
    pages = sorted(ROOT.rglob("index.html"))
    for path in pages:
        page = Page()
        html = path.read_text(encoding="utf-8")
        page.feed(html)
        expected = BASE + (
            "" if path.parent == ROOT else path.parent.relative_to(ROOT).as_posix() + "/"
        )
        if page.h1 != 1 or not page.title or not page.description or page.canonical != expected:
            errors.append(f"{path}: missing/invalid H1, title, description, or canonical")
        if page.lang != "en-IN" or not page.viewport:
            errors.append(f"{path}: missing language or responsive viewport")
        if not page.og_title or not page.og_description or page.og_url != expected:
            errors.append(f"{path}: missing or mismatched social metadata")
        if (page.main, page.header, page.footer) != (1, 1, 1):
            errors.append(f"{path}: expected one main, header and footer landmark")
        if not page.nav_labels or any(not label for label in page.nav_labels):
            errors.append(f"{path}: navigation needs a descriptive label")
        if any(
            b - a > 1 for a, b in zip(page.heading_levels, page.heading_levels[1:], strict=False)
        ):
            errors.append(f"{path}: heading level skipped")
        if not page.download_buttons or any(href != DOWNLOAD for href in page.download_buttons):
            errors.append(f"{path}: a download button has the wrong URL")
        if "github.com/jashwanth-cse/TrainWatch/blob/main/docs/" in html:
            errors.append(f"{path}: legal page still links to GitHub docs")
        if "jashwanth-cse.github.io/TrainWatch/" in html:
            errors.append(f"{path}: old GitHub Pages URL remains")
        for image in page.images:
            if image.get("alt") is None or not image.get("width") or not image.get("height"):
                errors.append(f"{path}: image missing alt text or dimensions: {image.get('src')}")
        for ref in page.references:
            url = urlsplit(ref)
            if url.scheme or url.netloc or ref.startswith("mailto:") or not url.path:
                continue
            target = (path.parent / unquote(url.path)).resolve()
            if target.is_dir():
                target /= "index.html"
            if not target.is_relative_to(ROOT) or not target.is_file():
                errors.append(f"{path}: broken local reference {ref}")

        if path == ROOT / "index.html":
            match = re.search(
                r'<script type="application/ld\+json">(.*?)</script>', html, re.DOTALL
            )
            if not match or json.loads(match.group(1)).get("downloadUrl") != DOWNLOAD:
                errors.append(f"{path}: SoftwareApplication download URL is out of date")
            elif json.loads(match.group(1)).get("url") != BASE:
                errors.append(f"{path}: SoftwareApplication website URL is out of date")

    sitemap = ET.parse(ROOT / "sitemap.xml")
    locations = {
        node.text
        for node in sitemap.findall(
            "{http://www.sitemaps.org/schemas/sitemap/0.9}url/{http://www.sitemaps.org/schemas/sitemap/0.9}loc"
        )
    }
    expected_locations = {
        BASE + ("" if p.parent == ROOT else p.parent.relative_to(ROOT).as_posix() + "/")
        for p in pages
    }
    if locations != expected_locations:
        errors.append("sitemap.xml URLs do not match the published pages")
    robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
    if f"Sitemap: {BASE}sitemap.xml" not in robots:
        errors.append("robots.txt does not point to the production sitemap")
    headers = (ROOT / "_headers").read_text(encoding="utf-8")
    if "pages.dev/*" not in headers or "X-Robots-Tag: noindex" not in headers:
        errors.append("Cloudflare preview URLs need a noindex response header")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Site validation passed: {len(pages)} pages, references, metadata and sitemap")


if __name__ == "__main__":
    main()
