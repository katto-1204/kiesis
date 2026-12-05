from collections import Counter
from datetime import datetime
from io import BytesIO, StringIO
from pathlib import Path
from xml.sax.saxutils import escape
import csv
import os
from zoneinfo import ZoneInfo

from docx import Document
from docx.shared import Inches, Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from pydantic import BaseModel

from .analysis import table
from .profile import PROFILE


REPORTS = {
    "audit": "Thesis alignment audit",
    "corrections": "Manuscript revision and correction report",
    "dataset": "Dataset validation report",
    "laboratory": "Laboratory quality control report",
    "reconciliation": "Plate inventory reconciliation",
    "statistics": "Statistical analysis report",
    "alignment": "Research objective alignment matrix",
    "roadmap": "Research roadmap and progress",
    "issues": "Outstanding research issues",
    "adviser": "Adviser meeting summary",
    "defense": "Defense readiness and review package",
    "discussion": "Results, discussion, and conclusions draft",
    "revision": "Approved manuscript copy",
}
FIGURES = {"paired", "qq", "difference", "box", "spearman", "sensory", "sanitary", "temperature",
           "humidity", "inventory", "validation"}
MEDIA = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf", "csv": "text/csv; charset=utf-8", "png": "image/png", "svg": "image/svg+xml",
}


class ReportRequest(BaseModel):
    kind: str
    format: str = "docx"
    final: bool = False
    figure: str = "paired"
    medium: str = "PCA"


def show(value):
    if value is None:
        return "—"
    if isinstance(value, (list, tuple)):
        return ", ".join(show(item) for item in value)
    if isinstance(value, float):
        return f"{value:.6g}"
    return str(value)


def evidence_text(refs, names):
    return "\n".join(f"{names.get(row['file'], row.get('label', row['file']))} · {row['locator']}".strip()
                     for row in refs)


def defense(snapshot):
    stats = snapshot["statistics"]
    scope = snapshot["scope"]
    critical = [item for item in snapshot["issues"] if item["severity"] == "critical" and item["status"] != "resolved"]
    questions = [
        {"question": "Why is the comparison paired?", "answer": "Distinct morning and afternoon meat samples are matched by stall. Technical plates contribute to laboratory calculations.",
         "evidence": [link for row in scope["samples"][:2] for link in row["evidence"][:1]]},
        {"question": "What does this design establish about display time?", "answer": "The study compares selling periods. Collection timing, slaughter batch, and restocking limit interpretations about bacterial growth.",
         "evidence": [link for row in snapshot["issues"] if row["id"] == "MAN-013" for link in row["evidence"][:2]]},
    ]
    for item in critical[:8]:
        questions.append({"question": f"How will you address {item['title'].lower().rstrip('?')}?",
                          "answer": item["actual"] + " " + item["action"], "evidence": item["evidence"][:3]})
    return {"ready": snapshot["roadmap"]["defense_ready"], "adviser_approval": snapshot["roadmap"]["adviser_approval"],
            "summary": f"{scope['stalls']} recorded stalls, {len(scope['samples'])} biological samples and {scope['pairs']} stall pairs. Current analysis is {stats['status'].lower()}.",
            "analysis": f"TPC numerical pairs: {stats['paired']['PCA']['n']}. Presumptive coliform numerical pairs: {stats['paired']['MCA']['n']}.",
            "questions": questions, "checklist": [task for task in snapshot["roadmap"]["tasks"] if task["status"] != "Verified"],
            "outline": ["Thesis title and research gap", "Four objectives", "Sites and matched sampling design", "Instruments and laboratory QC",
                        "Statistical rationale and assumptions", "Results by objective", "Limitations and interpretation", "Conclusions and recommendations"]}


def discussion(snapshot):
    stats = snapshot["statistics"]
    field = snapshot["field"]
    portions = [
        ["Sanitary practices and environment", f"The record includes {len(field['sanitary'])} checklist item observations and {len(field['environment'])} environmental observations. Table 1 reports the denominators and descriptive summaries."],
        ["Bacterial load and organoleptic quality", f"Tables 2–4 summarize {len(field['sensory'])} sensory observations and the quantified bacterial outcomes by selling period. Sensory categories describe observed quality."],
    ]
    paired = []
    for medium, name in (("PCA", "TPC"), ("MCA", "presumptive coliform")):
        row = stats["paired"][medium]
        paired.append(f"{name}: {row['n']} complete pairs; PM−AM mean {show(row['mean_difference'])} log₁₀ CFU/g (interval {show(row['ci_low'])} to {show(row['ci_high'])}); p={show(row['p'])}.")
        paired.extend(f"Stall {entry['stall']}: {entry['reason']}." for entry in row["excluded"])
    portions.append(["Matched selling periods", " ".join(paired)])
    portions.append(["Sanitation and microbial load", " ".join(
        f"{medium}: n={row['n']}, Spearman ρ={show(row['rho'])}, exploratory permutation p={show(row['p'])}."
        for medium, row in stats["spearman"].items())])
    portions.append(["Interpretation and limitations", "The comparison is observational and matched by stall. Unknown display duration, restocking, and shared sampling dates affect interpretation. Discuss only measured endpoints and reviewed literature."])
    return {"status": stats["status"], "objectives": portions,
            "literature": [row for row in snapshot["literature"]["citations"] if row["support"] == "supports"]}


def report_content(kind, snapshot, decisions):
    stats = snapshot["statistics"]
    roadmap = snapshot["roadmap"]
    lab = snapshot["laboratory"]
    names = {row["id"]: row["name"] for row in snapshot["files"]}
    open_issues = [row for row in snapshot["issues"] if row["status"] != "resolved"]
    sections = []
    tables = []
    if kind in {"audit", "issues", "corrections", "laboratory", "dataset"}:
        selected = snapshot["issues"] if kind == "audit" else open_issues
        prefixes = {"corrections": ("MAN-",), "laboratory": ("LAB-", "CFU-"), "dataset": ("DATA-",)}
        if kind in prefixes:
            selected = [row for row in selected if row["id"].startswith(prefixes[kind])]
        for item in selected:
            sections.append((f"{item['id']} · {item['title']}",
                             f"{item['severity'].title()} · {item['status'].title()}\n{item['actual']}\n{item['action']}\n"
                             + evidence_text(item["evidence"], names)))
    if kind in {"audit", "alignment"}:
        tables.append(table(1, "Objective alignment", ["Objective", "Variables", "Instrument", "Data", "Method", "Results", "Discussion", "Conclusion", "Status"],
                            [[row[key] for key in ("title", "variables", "instrument", "data", "method", "results", "discussion", "conclusion", "status")]
                             for row in snapshot["alignment"]]))
    if kind in {"audit", "laboratory", "reconciliation"}:
        tables.append(table(len(tables) + 1, "Plate inventory", ["Category", "Recorded", "Reported"],
                            [[key, lab["inventory"]["recorded"][key], lab["inventory"]["reported"][key]]
                             for key in ("PCA", "MCA", "controls", "total")]))
        reconciliation = lab["inventory"]["reconciliation"]
        sections.append(("Control evidence and inventory basis", f"{len(lab['controls'])} control records verified in the workspace. "
                         f"Reported control growth: {lab['inventory']['reported_growth']}. "
                         + (reconciliation["note"] if reconciliation else "Reported category overlap remains unresolved.")))
    if kind == "dataset":
        tables.append(table(1, "Worksheet inventory", ["File", "Worksheet", "Cells", "Formulas", "Cached errors"],
                            [[row[key] for key in ("name", "sheet", "cells", "formulas", "errors")] for row in snapshot["sheets"]]))
    if kind in {"statistics", "discussion"}:
        tables.extend(stats["tables"])
        draft = discussion(snapshot)
        sections.extend(tuple(item) for item in draft["objectives"])
        if draft["literature"]:
            sections.append(("Reviewed supporting references", "\n".join(item["text"] for item in draft["literature"])))
    if kind == "roadmap":
        tables.append(table(1, "Research tasks", ["Task", "Phase", "Status", "Requirement"],
                            [[row["title"], roadmap["phases"][row["phase"] - 1]["name"], row["status"], row["requirements"]]
                             for row in roadmap["tasks"]]))
    if kind in {"adviser", "corrections"}:
        selected_kinds = {"adviser"} if kind == "adviser" else {"revision"}
        sections.extend((f"{row['target']} · {row['state']}", row["note"] + "\n" + ((row["value"] or {}).get("text") or "")
                         + "\n" + evidence_text(row["evidence"], names))
                        for row in decisions if row["kind"] in selected_kinds)
    if kind == "defense":
        package = defense(snapshot)
        sections.extend([("Study summary", package["summary"]), ("Statistical rationale", package["analysis"]),
                         ("Readiness", f"{roadmap['verified']} of {roadmap['total']} requirements verified. "
                          f"Software defense readiness: {'verified' if package['ready'] else 'pending'}. "
                          f"Adviser approval: {'recorded' if package['adviser_approval'] else 'pending'}."),
                         ("Presentation outline", "\n".join(package["outline"]))])
        sections.extend((row["question"], row["answer"] + "\n" + evidence_text(row["evidence"], names)) for row in package["questions"])
        tables.append(table(1, "Outstanding defense requirements", ["Task", "Status", "Requirement"],
                            [[row["title"], row["status"], row["requirements"]] for row in package["checklist"]]))
    return sections, tables


def docx_report(title, header, sections, tables):
    document = Document()
    for style_name in ("Normal", "Title", "Heading 1", "Heading 2"):
        font = document.styles[style_name].font
        font.name, font.size, font.color.rgb = "Times New Roman", Pt(12 if style_name == "Normal" else 14), RGBColor(0, 0, 0)
    for section in document.sections:
        section.left_margin = section.right_margin = Inches(0.75)
    document.add_heading(title, 0)
    for line in header:
        document.add_paragraph(line)
    for index, (name, body) in enumerate(sections, 1):
        document.add_heading(f"{index}. {name}", level=1)
        document.add_paragraph(body)
    for row in tables:
        document.add_heading(f"Table {row['number']}. {row['title']}", level=2)
        grid = document.add_table(rows=1, cols=len(row["columns"]))
        grid.style = "Table Grid"
        for cell, value in zip(grid.rows[0].cells, row["columns"], strict=True):
            cell.text = value
        for items in row["rows"]:
            for cell, value in zip(grid.add_row().cells, items, strict=True):
                cell.text = show(value)
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def pdf_report(title, header, sections, tables):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle

    fonts = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    if not (fonts / "times.ttf").is_file():
        raise ValueError("Install Times New Roman on this Windows PC to generate the academic PDF.")
    pdfmetrics.registerFont(TTFont("ThesisTNR", str(fonts / "times.ttf")))
    pdfmetrics.registerFont(TTFont("ThesisTNRBold", str(fonts / "timesbd.ttf")))
    wide = any(len(item["columns"]) > 7 for item in tables)
    size = landscape(A4) if wide else A4
    body_style = ParagraphStyle("Body", fontName="ThesisTNR", fontSize=12, leading=15, spaceAfter=6)
    header_style = ParagraphStyle("Metadata", parent=body_style, leading=14, spaceAfter=3)
    heading_style = ParagraphStyle("Head", parent=body_style, fontName="ThesisTNRBold", fontSize=14, leading=17,
                                   keepWithNext=True, spaceBefore=7)
    tabular = ParagraphStyle("Cell", parent=body_style, fontSize=10, leading=12, splitLongWords=True)

    def para(value, style=body_style):
        return Paragraph(escape(show(value)).replace("\n", "<br/>"), style)

    story = [para(title, heading_style), *[para(line, header_style) for line in header]]
    for index, (name, body) in enumerate(sections, 1):
        story.extend([Spacer(1, 5), para(f"{index}. {name}", heading_style), para(body)])
    for row in tables:
        story.append(para(f"Table {row['number']}. {row['title']}", heading_style))
        values = [[para(value, tabular) for value in items] for items in [row["columns"], *row["rows"]]]
        weights = [1.0] * len(row["columns"])
        if row["columns"][0] in {"Instrument", "Objective", "File", "Task"}:
            weights[0] = 2.2
        if row["columns"][-1] in {"Method", "Requirement"}:
            weights[-1] = 1.8
        widths = [(size[0] - 100) * weight / sum(weights) for weight in weights]
        grid = LongTable(values, repeatRows=1, colWidths=widths)
        grid.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), .4, colors.black), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        story.append(grid)
    output = BytesIO()
    SimpleDocTemplate(output, pagesize=size, rightMargin=44, leftMargin=44,
                      topMargin=46, bottomMargin=46, title=title).build(story)
    return output.getvalue()


def safe_cell(value):
    return "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")) else value


def tabular_export(format, title, header, sections, tables):
    groups = [("Context", ["Field", "Value"], [["Report", title], *[["Context", item] for item in header],
               *[[key, value] for key, value in sections]])]
    groups.extend((f"Table {row['number']}", row["columns"], row["rows"]) for row in tables)
    if format == "csv":
        buffer = StringIO()
        writer = csv.writer(buffer)
        writer.writerow(["Section", "Type", "Values"])
        for name, columns, rows in groups:
            writer.writerow([name, "Columns", *map(safe_cell, columns)])
            writer.writerows([name, "Record", *[safe_cell(item) if isinstance(item, (str, int, float)) else show(item) for item in row]] for row in rows)
        return buffer.getvalue().encode("utf-8-sig")
    book = Workbook()
    book.remove(book.active)
    for name, columns, rows in groups:
        sheet = book.create_sheet(name)
        sheet.append(columns)
        for row in rows:
            sheet.append([safe_cell(value) if isinstance(value, (str, int, float)) else show(value) for value in row])
        for cell in sheet[1]:
            cell.font = Font(name="Times New Roman", size=12, bold=True)
            sheet.column_dimensions[cell.column_letter].width = (
                80 if name == "Context" and cell.column == 2 else min(38, max(15, len(str(cell.value)) + 4))
            )
        for cells in sheet.iter_rows(min_row=2):
            lines = 1
            for cell in cells:
                cell.font = Font(name="Times New Roman", size=12)
                if isinstance(cell.value, str):
                    cell.alignment = Alignment(vertical="top", wrap_text=True)
                    width = int(sheet.column_dimensions[cell.column_letter].width - 2)
                    lines = max(lines, sum(max(1, (len(line) + width - 1) // width) for line in cell.value.splitlines()))
            sheet.row_dimensions[cells[0].row].height = min(390, 16 * lines)
        sheet.freeze_panes = "B2"
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def figure(snapshot, request, config_dir):
    if request.figure not in FIGURES or request.medium not in {"PCA", "MCA"}:
        raise ValueError("Select a supported figure and medium.")
    os.environ.setdefault("MPLCONFIGDIR", str(config_dir))
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure

    stats = snapshot["statistics"]
    medium = request.medium
    fig = Figure(figsize=(7.5, 4.8), layout="constrained")
    FigureCanvasAgg(fig)
    ax = fig.add_subplot()
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="y", color="#dddddd")
    paired = [row for row in stats["pairs"] if row["eligibility"][medium]]
    plot = request.figure
    if plot == "paired":
        for row in paired:
            ax.plot([0, 1], [row["AM"][medium]["log"], row["PM"][medium]["log"]], "o-", color="black", alpha=.55)
        ax.set(xticks=[0, 1], xticklabels=["AM", "PM"], ylabel="log₁₀ CFU/g")
    elif plot == "qq":
        xy = stats["paired"][medium]["assumptions"]["qq"]
        ax.scatter([row[0] for row in xy], [row[1] for row in xy], c="black")
        ax.set(xlabel="Theoretical quantile", ylabel="Ordered difference (log₁₀ CFU/g)")
    elif plot == "difference":
        ax.hist(stats["paired"][medium]["difference"], color="white", edgecolor="black")
        ax.set(xlabel="PM − AM (log₁₀ CFU/g)", ylabel="Stall pairs")
    elif plot in {"box", "sensory", "temperature", "humidity"}:
        if plot == "box":
            data = [[row[medium]["log"] for row in stats["samples"] if row["period"] == period and row[medium]["log"] is not None] for period in ("AM", "PM")]
            y = "log₁₀ CFU/g"
        elif plot == "sensory":
            data = [[row["total"] for row in snapshot["field"]["sensory"] if row["period"] == period and row["total"] is not None] for period in ("AM", "PM")]
            y = "Organoleptic score"
        else:
            parameter, y = ("Temperature", "Temperature (°C)") if plot == "temperature" else ("Humidity", "Relative humidity (%)")
            data = [[row["value"] for row in snapshot["field"]["environment"] if row["period"] == period
                     and parameter in row["parameter"] and row["value"] is not None] for period in ("AM", "PM")]
        ax.boxplot(data, tick_labels=[f"AM (n={len(data[0])})", f"PM (n={len(data[1])})"])
        ax.set(ylabel=y)
    elif plot == "spearman":
        points = stats["spearman"][medium]["points"]
        ax.scatter([row["score"] for row in points], [row["load"] for row in points], c="black")
        ax.set(xlabel="Sanitary checklist score", ylabel="Matched mean log₁₀ CFU/g")
    elif plot == "sanitary":
        rows = [row for row in stats["tables"][0]["rows"] if row[1] == "Stall"]
        ax.barh(range(len(rows)), [row[4] or 0 for row in rows], color="black")
        ax.set(yticks=range(len(rows)), yticklabels=[f"Item {index + 1} (n={row[2]})" for index, row in enumerate(rows)], xlabel="Compliance (%)")
    elif plot == "inventory":
        inventory = snapshot["laboratory"]["inventory"]
        categories = ["PCA", "MCA", "controls"]
        ax.bar([0, 1, 2], [inventory["recorded"][key] for key in categories], width=.35, color="black", label="Recorded")
        ax.bar([.35, 1.35, 2.35], [inventory["reported"][key] for key in categories], width=.35, color="white", edgecolor="black", label="Reported")
        ax.set(xticks=[.18, 1.18, 2.18], xticklabels=categories, ylabel="Plate records")
        ax.legend()
    else:
        counts = Counter(item["severity"] for item in snapshot["issues"] if item["status"] != "resolved")
        ax.bar(list(counts), list(counts.values()), color="black")
        ax.set(ylabel="Open findings")
    n = stats["spearman"][medium]["n"] if plot == "spearman" else len(paired)
    suffix = f" · {medium} · n={n} matched stalls" if plot in {"paired", "qq", "difference", "spearman"} else ""
    ax.set_title(f"{plot.title()}{suffix}\n{stats['status']} · Dataset {stats['dataset_hash'][:10]}")
    output = BytesIO()
    fig.savefig(output, format=request.format, dpi=180)
    return output.getvalue()


def approved_revision(store, snapshot, decisions):
    file = next((row for row in snapshot["files"] if row["id"] == snapshot["manuscript"]), None)
    if not file or not file["name"].lower().endswith(".docx"):
        raise ValueError("Activate a DOCX manuscript to export approved edits.")
    active = {}
    for row in decisions:
        if row["kind"] == "revision" and row["state"] in {"approved", "revoked", "rejected"}:
            active[row["target"]] = row
    revisions = [row for row in active.values() if row["state"] == "approved" and row["value"].get("manuscript") == file["id"]]
    if not revisions:
        raise ValueError("Approve at least one paragraph revision for the current manuscript.")
    document = Document(store.blob(file["sha"]))
    edited = set()
    for row in revisions:
        index = int(row["value"]["locator"].split(":")[1]) - 1
        if index in edited or not 0 <= index < len(document.paragraphs):
            raise ValueError("Multiple approvals target one paragraph or its locator is unavailable.")
        document.paragraphs[index].text = row["value"]["text"]
        edited.add(index)
    output = BytesIO()
    document.save(output)
    return output.getvalue()


def render(store, request, current, decisions):
    snapshot = current["snapshot"]
    if request.format not in MEDIA:
        raise ValueError("Select a supported report format.")
    if request.kind == "figure" and request.format in {"png", "svg"}:
        return "KIESIS-" + request.figure + "-" + request.medium, figure(snapshot, request, store.root / "plot-cache")
    if request.kind not in REPORTS or request.format in {"png", "svg"}:
        raise ValueError("Select a valid report and format.")
    if request.kind == "revision":
        if request.format != "docx":
            raise ValueError("Approved manuscript copies are exported as DOCX.")
        return "KIESIS-approved-manuscript", approved_revision(store, snapshot, decisions)
    title = REPORTS[request.kind]
    label = "Approved research output" if request.final else "Research review draft"
    header = [PROFILE["researcher"], PROFILE["title"], label, f"Analysis: {snapshot['statistics']['status']}",
              f"Created {datetime.now(ZoneInfo('Asia/Singapore')).isoformat(timespec='seconds')} · Audit {current['id']}",
              f"Dataset {snapshot['statistics']['dataset_hash']}",
              "Sources: " + ", ".join(f"{row['name']} [{row['sha'][:12]}]" for row in snapshot["files"])]
    if request.kind == "audit":
        header.append(f"Historical reviewer baseline: {snapshot['historical']['score']}/100 (heuristic).")
    sections, tables = report_content(request.kind, snapshot, decisions)
    output = docx_report(title, header, sections, tables) if request.format == "docx" else (
        pdf_report(title, header, sections, tables) if request.format == "pdf" else
        tabular_export(request.format, title, header, sections, tables)
    )
    return "KIESIS-" + request.kind, output
