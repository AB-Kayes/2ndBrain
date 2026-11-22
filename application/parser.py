from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Any, Literal

import yaml
from pypdf import PdfReader

from domain.errors import ValidationError
from domain.models import ParsedDocument, WikilinkRef

SUPPORTED_EXTENSIONS: frozenset[str] = frozenset({".md", ".pdf", ".txt"})

_FRONTMATTER_RE = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.DOTALL)
_FENCED_CODE_RE = re.compile(r"```.*?```", re.DOTALL)
_INLINE_CODE_RE = re.compile(r"`[^`\n]+`")
_URL_RE = re.compile(r"https?://\S+")
_H1_RE = re.compile(r"^\s*#\s+(.+?)\s*$", re.MULTILINE)
_INLINE_TAG_RE = re.compile(r"(?<![A-Za-z0-9_/&])#([A-Za-z][A-Za-z0-9_/-]*)")
_WIKILINK_RE = re.compile(r"(?<!!)\[\[([^\[\]\n]+?)\]\]")


def _strip_code_and_urls(text: str) -> str:
    cleaned = _FENCED_CODE_RE.sub(" ", text)
    cleaned = _INLINE_CODE_RE.sub(" ", cleaned)
    cleaned = _URL_RE.sub(" ", cleaned)
    return cleaned


def _normalize_tag(raw: str) -> str:
    return raw.strip().lstrip("#").strip().lower()


def _extract_frontmatter_tags(frontmatter: dict[str, Any]) -> list[str]:
    raw_tags = frontmatter.get("tags") or frontmatter.get("tag")
    if not raw_tags:
        return []
    result: list[str] = []
    if isinstance(raw_tags, str):
        parts = re.split(r"[,;\s]+", raw_tags)
        result.extend(_normalize_tag(p) for p in parts if _normalize_tag(p))
    elif isinstance(raw_tags, list):
        for item in raw_tags:
            if isinstance(item, (str, int, float)):
                norm = _normalize_tag(str(item))
                if norm:
                    result.append(norm)
    return result


def _parse_wikilinks(body_without_code: str) -> list[WikilinkRef]:
    seen: set[tuple[str, str | None, str | None]] = set()
    refs: list[WikilinkRef] = []
    for match in _WIKILINK_RE.finditer(body_without_code):
        raw = match.group(1).strip()
        if not raw:
            continue
        alias: str | None = None
        heading: str | None = None
        target_part = raw
        if "|" in target_part:
            target_part, alias_part = target_part.split("|", 1)
            alias = alias_part.strip() or None
        if "#" in target_part:
            target_part, heading_part = target_part.split("#", 1)
            heading = heading_part.strip() or None
        target_title = target_part.strip()
        if not target_title:
            continue
        key = (target_title.lower(), alias, heading)
        if key not in seen:
            seen.add(key)
            refs.append(WikilinkRef(target_title=target_title, alias=alias, heading=heading))
    return refs


def _decode_text_bytes(raw_bytes: bytes) -> str:
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _serialize_frontmatter(data: dict[str, Any]) -> dict[str, Any]:
    """Ensure YAML values (dates, sets, etc.) are JSON-serializable."""
    out: dict[str, Any] = {}
    for k, v in data.items():
        key = str(k)
        if isinstance(v, (str, int, float, bool)) or v is None:
            out[key] = v
        elif isinstance(v, list):
            out[key] = [
                item if isinstance(item, (str, int, float, bool)) or item is None else str(item)
                for item in v
            ]
        elif isinstance(v, dict):
            out[key] = _serialize_frontmatter(v)
        else:
            out[key] = str(v)
    return out


def parse_document_bytes(
    filename: str,
    raw_bytes: bytes,
    override_title: str | None = None,
) -> ParsedDocument:
    """Parse .md, .pdf, or .txt bytes into structured metadata and text."""
    path = Path(filename)
    ext = path.suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValidationError(
            f"Unsupported file extension '{ext}'. Supported formats: .md, .pdf, .txt"
        )

    file_type: Literal["md", "pdf", "txt"] = ext.lstrip(".")  # type: ignore[assignment]
    fallback_title = (override_title or path.stem or "Untitled").strip()

    if file_type == "pdf":
        return _parse_pdf(fallback_title, raw_bytes)

    raw_text = _decode_text_bytes(raw_bytes)
    if file_type == "md":
        return _parse_markdown(fallback_title, raw_text, override_title=override_title)
    return _parse_txt(fallback_title, raw_text)


def _parse_markdown(
    fallback_title: str,
    raw_content: str,
    override_title: str | None = None,
) -> ParsedDocument:
    frontmatter: dict[str, Any] = {}
    warnings: list[str] = []
    body_text = raw_content

    fm_match = _FRONTMATTER_RE.match(raw_content)
    if fm_match:
        fm_raw = fm_match.group(1)
        body_text = raw_content[fm_match.end() :]
        try:
            loaded = yaml.safe_load(fm_raw)
            if isinstance(loaded, dict):
                frontmatter = _serialize_frontmatter(loaded)
        except yaml.YAMLError as exc:
            warnings.append(f"Frontmatter YAML could not be parsed cleanly: {exc}")

    # Title precedence: explicit override -> frontmatter.title -> first H1 -> filename stem
    title = fallback_title
    if override_title and override_title.strip():
        title = override_title.strip()
    elif isinstance(frontmatter.get("title"), str) and frontmatter["title"].strip():
        title = frontmatter["title"].strip()
    else:
        h1_match = _H1_RE.search(body_text)
        if h1_match:
            title = h1_match.group(1).strip()

    stripped_body = _strip_code_and_urls(body_text)
    tags_set: list[str] = []
    seen_tags: set[str] = set()
    for tag in _extract_frontmatter_tags(frontmatter):
        if tag not in seen_tags:
            seen_tags.add(tag)
            tags_set.append(tag)
    for match in _INLINE_TAG_RE.finditer(stripped_body):
        tag = _normalize_tag(match.group(1))
        if tag and tag not in seen_tags:
            seen_tags.add(tag)
            tags_set.append(tag)

    wikilinks = _parse_wikilinks(stripped_body)
    words = body_text.split()

    return ParsedDocument(
        title=title,
        file_type="md",
        raw_content=raw_content,
        body_text=body_text,
        frontmatter=frontmatter,
        tags=tags_set,
        wikilinks=wikilinks,
        word_count=len(words),
        char_count=len(raw_content),
        warnings=warnings,
    )


def _parse_txt(title: str, raw_content: str) -> ParsedDocument:
    words = raw_content.split()
    return ParsedDocument(
        title=title,
        file_type="txt",
        raw_content=raw_content,
        body_text=raw_content,
        frontmatter={},
        tags=[],
        wikilinks=[],
        word_count=len(words),
        char_count=len(raw_content),
        warnings=[],
    )


def _parse_pdf(title: str, raw_bytes: bytes) -> ParsedDocument:
    warnings: list[str] = []
    pages: list[tuple[int, str]] = []
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise ValidationError(f"Failed to read PDF file: {exc}") from exc

    meta_title = None
    if reader.metadata and getattr(reader.metadata, "title", None):
        candidate = str(reader.metadata.title).strip()
        if candidate:
            meta_title = candidate

    extracted_parts: list[str] = []
    for idx, page in enumerate(reader.pages, start=1):
        try:
            text = (page.extract_text() or "").replace("\r\n", "\n").strip()
        except Exception as exc:
            warnings.append(f"Failed to extract text on page {idx}: {exc}")
            text = ""
        if text:
            pages.append((idx, text))
            extracted_parts.append(f"[Page {idx}]\n{text}")

    combined = "\n\n".join(extracted_parts)
    if not combined.strip():
        warnings.append(
            "No extractable text layer found in PDF; "
            "scanned/image-only PDF OCR is not supported in v1."
        )

    frontmatter: dict[str, Any] = {"page_count": len(reader.pages)}
    if meta_title:
        frontmatter["pdf_title"] = meta_title

    return ParsedDocument(
        title=meta_title or title,
        file_type="pdf",
        raw_content=combined,
        body_text=combined,
        frontmatter=frontmatter,
        tags=[],
        wikilinks=[],
        word_count=len(combined.split()),
        char_count=len(combined),
        warnings=warnings,
        pages=pages,
    )
