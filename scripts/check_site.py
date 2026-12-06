"""Validate the static TrainWatch site before publishing it."""

import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1] / "site"
BASE = "https://jashwanth-cse.github.io/TrainWatch/"


class Page(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.h1 = 0
        self.title = False
        self.description = False
        self.canonical: str | None = None
        self.references: list[str] = []
        self.images: list[dict[str, str | None]] = []

    def handle_starttag(self, tag: str, attr_pairs: list[tuple[str, str | None]]) -> None:
        attrs = dict(attr_pairs)
        if tag == "h1":
            self.h1 += 1
        elif tag == "title":
            self.title = True
        elif tag == "meta" and attrs.get("name") == "description":
            self.description = bool(attrs.get("content"))
        elif tag == "link" and attrs.get("rel") == "canonical":
            self.canonical = attrs.get("href")
        href = attrs.get("href")
        src = attrs.get("src")
        if tag in {"a", "link"} and href:
            self.references.append(href)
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
        if "github.com/jashwanth-cse/TrainWatch/blob/main/docs/" in html:
            errors.append(f"{path}: legal page still links to GitHub docs")
        for image in page.images:
            if not image.get("alt") or not image.get("width") or not image.get("height"):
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
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Site validation passed: {len(pages)} pages, references, metadata and sitemap")


if __name__ == "__main__":
    main()
