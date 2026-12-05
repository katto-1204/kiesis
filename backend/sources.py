from datetime import date, datetime, time, timedelta
from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile
import re

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph
from openpyxl import load_workbook
from pypdf import PdfReader


MAX_FILE = 30 * 1024 * 1024
PRIMARY_DATASET = "Thesis_Consolidated_with_CFU (1).xlsx"
SOURCE_ROLES = {
    "eto muna.docx": "manuscript",
    "SANTOS, K. Thesis Alignment Scan.docx": "historical audit",
    "SANTOS, K. Thesis Alignment Scan.pdf": "historical audit",
    "bacterial_counts_CFU_editable (1).xlsx": "dataset",
    "Book1_consolidated (1).xlsx": "dataset",
    PRIMARY_DATASET: "dataset",
}
STARTER_SOURCES = {name: role for name, role in SOURCE_ROLES.items() if role != "dataset" or name == PRIMARY_DATASET}
ROLES = {"manuscript", "historical audit", "dataset", "laboratory evidence", "field evidence",
         "plate photograph", "adviser feedback", "literature", "instrument", "other evidence"}
EVIDENCE_ROLES = ROLES - {"manuscript", "historical audit", "dataset"}


def clean(text):
    return " ".join(str(text if text is not None else "").split())


def identify(name):
    for known, role in SOURCE_ROLES.items():
        if name.casefold() == known.casefold():
            return role
    folded = name.casefold()
    suffix = Path(folded).suffix
    if suffix in {".png", ".jpg", ".jpeg", ".webp"}:
        return "plate photograph"
    if suffix == ".xlsx":
        return "dataset"
    if "alignment" in folded and any(word in folded for word in ("scan", "audit")):
        return "historical audit"
    if "thesis" in folded and suffix == ".docx":
        return "manuscript"
    return None


def plain(value):
    if isinstance(value, (date, datetime, time)):
        return value.isoformat()
    if isinstance(value, timedelta):
        return value.total_seconds()
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def inspect_package(data, suffix):
    with ZipFile(BytesIO(data)) as package:
        entries = package.infolist()
        if len(entries) > 3000 or sum(entry.file_size for entry in entries) > 140 * 1024 * 1024:
            raise ValueError("The document package expands beyond the import limit.")
        if any("vbaproject" in entry.filename.casefold() for entry in entries):
            raise ValueError("Upload a macro-free copy.")
        root = "word/document.xml" if suffix == ".docx" else "xl/workbook.xml"
        if root not in package.namelist():
            raise ValueError("File contents do not match the extension.")


def workbook(data):
    original = load_workbook(BytesIO(data), read_only=False, data_only=False, keep_links=False)
    cached = load_workbook(BytesIO(data), read_only=False, data_only=True, keep_links=False)
    try:
        result = []
        total = 0
        for worksheet in original.worksheets:
            cells = []
            for cell in sorted(worksheet._cells.values(), key=lambda item: (item.row, item.column)):
                if cell.value is None:
                    continue
                total += 1
                if total > 120000:
                    raise ValueError("This workbook exceeds 120,000 populated cells.")
                peer = cached[worksheet.title][cell.coordinate]
                formula = None
                if cell.data_type == "f":
                    formula = getattr(cell.value, "text", None) or str(cell.value)
                cells.append({
                    "address": cell.coordinate, "row": cell.row, "column": cell.column,
                    "value": plain(peer.value if formula else cell.value),
                    "formula": formula, "type": cell.data_type,
                    "cached_type": peer.data_type if formula else None, "format": cell.number_format,
                })
            result.append({"name": worksheet.title, "state": worksheet.sheet_state,
                           "merges": [str(item) for item in worksheet.merged_cells.ranges],
                           "rows": worksheet.max_row, "columns": worksheet.max_column, "cells": cells})
        return {"sheets": result, "passages": []}
    finally:
        original.close()
        cached.close()


HEADINGS = {
    "abstract", "introduction", "background of the study", "significance of the study", "objectives of the study",
    "time and place of the study", "limitations of the study", "definition of terms",
    "review of related literature", "methodology", "materials and methods", "research design",
    "statistical analysis", "results and discussion", "summary of findings", "conclusion", "recommendations",
    "references", "bibliography",
}


def docx(data):
    document = Document(BytesIO(data))
    passages = []
    section = "Front matter"
    paragraph_number = table_number = 0
    for child in document.element.body.iterchildren():
        if child.tag == qn("w:p"):
            paragraph_number += 1
            paragraph = Paragraph(child, document)
            content = clean(paragraph.text)
            if not content:
                continue
            style = paragraph.style.name if paragraph.style else ""
            kind = "paragraph"
            if style.startswith("Heading") or content.casefold().strip(":") in HEADINGS or re.match(
                r"^(?:chapter\s+(?:[ivx]+|\d+)\b|appendix\s+\d+)", content, re.I
            ):
                section, kind = content, "heading"
            elif re.match(r"^(?:figure|table)\s+\d+", content, re.I):
                kind = "caption"
            passages.append({"id": f"p:{paragraph_number}", "section": section, "text": content, "kind": kind})
        elif child.tag == qn("w:tbl"):
            table_number += 1
            table = Table(child, document)
            rows = [[clean(cell.text) for cell in row.cells] for row in table.rows]
            passages.append({"id": f"t:{table_number}", "section": section, "kind": "table",
                             "text": "\n".join(" | ".join(row) for row in rows), "rows": rows})
    if not passages:
        raise ValueError("No readable paragraphs or tables were found.")
    return {"passages": passages, "sheets": [], "figures": len(document.inline_shapes)}


def pdf(data):
    reader = PdfReader(BytesIO(data))
    if reader.is_encrypted:
        raise ValueError("Upload an unlocked PDF copy.")
    if len(reader.pages) > 400:
        raise ValueError("The PDF exceeds the 400-page import limit.")
    passages = [
        {"id": f"page:{number}", "page": number, "section": f"Page {number}",
         "kind": "page", "text": page.extract_text() or ""}
        for number, page in enumerate(reader.pages, 1)
    ]
    warning = None if all(item["text"].strip() for item in passages) else (
        "Some pages have no searchable text. Review the original pages or supply an OCR copy."
    )
    return {"passages": passages, "sheets": [], "warning": warning}


def extract(name, data, role):
    suffix = Path(name).suffix.casefold()
    if not data or len(data) > MAX_FILE:
        raise ValueError("Supply a non-empty file no larger than 30 MB.")
    allowed = {".docx", ".pdf", ".xlsx", ".png", ".jpg", ".jpeg", ".webp", ".txt"}
    if suffix not in allowed:
        raise ValueError("Supported formats: DOCX, PDF, XLSX, PNG, JPEG, WebP and TXT.")
    if role == "dataset" and suffix != ".xlsx":
        raise ValueError("Datasets must be XLSX workbooks.")
    if role in {"manuscript", "historical audit"} and suffix not in {".docx", ".pdf"}:
        raise ValueError("Use a DOCX or PDF for a manuscript or alignment audit.")
    try:
        if suffix in {".docx", ".xlsx"}:
            inspect_package(data, suffix)
        if suffix == ".docx":
            return docx(data)
        if suffix == ".xlsx":
            return workbook(data)
        if suffix == ".pdf":
            if not data.startswith(b"%PDF-"):
                raise ValueError("The selected file is not a PDF.")
            return pdf(data)
        if suffix == ".txt":
            return {"passages": [{"id": "p:1", "kind": "paragraph", "section": "Evidence",
                                  "text": data.decode("utf-8-sig")}], "sheets": []}
        signatures = {".png": b"\x89PNG\r\n\x1a\n", ".jpeg": b"\xff\xd8", ".jpg": b"\xff\xd8", ".webp": b"RIFF"}
        if not data.startswith(signatures[suffix]) or (suffix == ".webp" and data[8:12] != b"WEBP"):
            raise ValueError("Image contents do not match the extension.")
        return {"passages": [], "sheets": []}
    except BadZipFile as exc:
        raise ValueError("The Office file is damaged or has the wrong format.") from exc


def report_group(name, role):
    if role == "historical audit":
        return re.sub(r"[^a-z0-9]+", "-", Path(name).stem.casefold()).strip("-")
    return None
