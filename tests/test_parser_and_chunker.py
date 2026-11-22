from __future__ import annotations

import io

import pytest
from pypdf import PdfWriter

from application.chunker import chunk_document
from application.parser import parse_document_bytes
from domain.errors import ValidationError


def _make_blank_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=300)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_parse_markdown_frontmatter_tags_and_wikilinks() -> None:
    md = """---
title: Retrieval Augmented Generation
tags:
  - AI
  - RAG/Pipelines
aliases:
  - RAG Notes
---

# Ignored Heading Because Frontmatter Title Wins

Using [[Vector Databases]] and [[ChromaDB|Chroma]] with [[Embeddings#Sentence Transformers]].
Inline tags like #semantic-search and #nlp/eval should be extracted.
Do not extract `#fake-in-code` or https://example.com/page#anchor or:

```python
#not_a_tag
[[NotALink]]
```
"""
    parsed = parse_document_bytes("rag.md", md.encode("utf-8"))
    assert parsed.title == "Retrieval Augmented Generation"
    assert parsed.file_type == "md"
    assert parsed.frontmatter["aliases"] == ["RAG Notes"]
    assert set(parsed.tags) == {"ai", "rag/pipelines", "semantic-search", "nlp/eval"}
    targets = {(w.target_title, w.alias, w.heading) for w in parsed.wikilinks}
    assert ("Vector Databases", None, None) in targets
    assert ("ChromaDB", "Chroma", None) in targets
    assert ("Embeddings", None, "Sentence Transformers") in targets
    assert not any(w.target_title == "NotALink" for w in parsed.wikilinks)


def test_parse_markdown_malformed_yaml_adds_warning_without_crashing() -> None:
    md = "---\ntitle: [unclosed\n---\n\n# Fallback Heading\nBody text here."
    parsed = parse_document_bytes("broken.md", md.encode("utf-8"))
    assert parsed.title == "Fallback Heading"
    assert len(parsed.warnings) == 1
    assert "YAML" in parsed.warnings[0]


def test_parse_blank_pdf_surfaces_non_ocr_warning() -> None:
    parsed = parse_document_bytes("scanned.pdf", _make_blank_pdf_bytes())
    assert parsed.file_type == "pdf"
    assert parsed.raw_content == ""
    assert any("OCR is not supported" in w for w in parsed.warnings)
    chunks = chunk_document("note-pdf", "hash123", parsed)
    assert chunks == []


def test_parse_txt_and_unsupported_extension() -> None:
    parsed = parse_document_bytes("ideas.txt", b"Simple plain text note.\nSecond line.")
    assert parsed.file_type == "txt"
    assert parsed.title == "ideas"
    assert parsed.word_count == 6

    with pytest.raises(ValidationError):
        parse_document_bytes("archive.zip", b"PK\x03\x04")


def test_chunker_tracks_heading_paths_versioned_ids_and_char_offsets() -> None:
    long_para = " ".join(
        f"Sentence number {i} explains vector similarity indexing." for i in range(40)
    )
    md = f"""# System Design

Intro paragraph.

## Storage Layer

### ChromaDB

{long_para}

## Query Pipeline

Fast semantic lookup across chunks.
"""
    parsed = parse_document_bytes("design.md", md.encode("utf-8"))
    chunks = chunk_document("n1", "abc999", parsed, chunk_size=300, chunk_overlap=60)
    assert len(chunks) >= 4
    assert chunks[0].chunk_id == "n1::abc999::chunk_0"
    assert any(c.heading_path == "System Design > Storage Layer > ChromaDB" for c in chunks)
    assert any(c.heading_path == "System Design > Query Pipeline" for c in chunks)

    for chunk in chunks:
        assert chunk.end_char > chunk.start_char
        sliced = parsed.raw_content[chunk.start_char : chunk.end_char]
        assert sliced[:25] == chunk.text[:25]
