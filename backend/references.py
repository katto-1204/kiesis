from collections import Counter, defaultdict
from os import environ
from urllib.parse import quote
import re
import unicodedata

import httpx

from .dataset import evidence, issue


PERSON = r"[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]+"
CITATION = re.compile(rf"\b(?P<name>{PERSON})(?:\s+(?:et al\.?|and {PERSON}|& {PERSON}))?\s*[,(]?\s*(?P<year>(?:19|20)\d{{2}}[a-z]?)\b")
DOI = re.compile(r"10\.\d{4,9}/[-._;()/:A-Z0-9]+", re.I)
URL = re.compile(r"https?://[^\s<>\]]+")
STANDARD = re.compile(r"\bISO\s+(\d+(?:[-–]\d+)?):\s*(\d{4})\b", re.I)
TOPICS = {
    "Philippine swine production": r"swine production|swine inventory|pork production",
    "Wet market context": r"wet market|talipapa|roadside",
    "Vendor hygiene": r"vendor hygiene|handwashing|sanitary practices",
    "Pork contamination": r"pork.{0,50}contaminat|contaminat.{0,50}pork",
    "Selling-period differences": r"time of sale|morning and afternoon|selling hours",
    "Environmental conditions": r"humidity|ambient temperature|flies",
    "Organoleptic assessment": r"organoleptic|sensory quality",
    "Enumeration limitations": r"presumptive|countable range|enumeration limit",
    "Sensory versus microbiological quality": r"sensory.{0,80}microbiolog|organoleptic.{0,80}bacter",
    "Sanitary compliance associations": r"sanitary.{0,100}(association|correlation)|(?:association|correlation).{0,100}sanitary",
    "Explicit local research gap": r"research gap|limited studies|little is known|lack of studies",
}


def norm(value):
    return re.sub(r"[^a-z0-9-]", "", unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().casefold())


def references(file, approved):
    if not file:
        return {"entries": [], "citations": [], "topics": [], "findings": []}
    passages = file["extraction"]["passages"]
    refs = [row for row in passages if row["kind"] == "paragraph" and re.match(r"^(references|bibliography)\b", row["section"], re.I)]
    refs_ids = {item["id"] for item in refs}
    entries = []
    by_author = defaultdict(list)
    for row in refs:
        text = row["text"]
        standard = STANDARD.search(text)
        year = re.search(r"\b((?:19|20)\d{2}[a-z]?)\b", text)
        author = re.match(PERSON, text)
        if not (standard or year and author):
            continue
        author_key = "iso" + standard[1].replace("–", "-") if standard else norm(author[0])
        year_value = standard[2] if standard else year[1]
        doi = DOI.search(text)
        url = URL.search(text)
        item = {"id": row["id"], "author": author_key, "year": year_value, "text": text,
                "author_words": re.findall(PERSON, text[:year.start()]) if year else [],
                "doi": doi[0].rstrip(".,;)") if doi else None,
                "url": url[0].rstrip(").,;") if url else None, "matched": 0,
                "evidence": [evidence(file, row["id"], "Bibliography · " + row["id"])]}
        entries.append(item); by_author[author_key].append(item)
    citations = []
    seen = set()
    for row in passages:
        if row["id"] in refs_ids or row["kind"] == "heading":
            continue
        occurrences = [(norm(match["name"]), match["year"], match[0]) for match in CITATION.finditer(row["text"])]
        occurrences.extend(("iso" + match[1].replace("–", "-"), match[2], match[0]) for match in STANDARD.finditer(row["text"]))
        for key, year, raw in occurrences:
            if key in {"from", "in", "since", "for", "august", "september", "october", "table", "figure", "iso"}:
                continue
            if (row["id"], key, year) in seen:
                continue
            seen.add((row["id"], key, year))
            candidates = by_author[key]
            matched = [item for item in candidates if item["year"] == year]
            coauthor = re.search(rf"(?:\band\s+|&\s*)(?P<name>{PERSON})", raw)
            author_mismatch = coauthor and matched and not any(
                norm(coauthor["name"]) in {norm(name) for name in item["author_words"]} for item in matched
            )
            for item in matched:
                item["matched"] += 1
            claim = approved.get(("citation", f"{row['id']}:{key}:{year}"))
            citations.append({"id": f"{row['id']}:{key}:{year}", "text": raw, "claim": row["text"],
                              "status": "Author spelling needs review" if author_mismatch else
                              "Matched" if len(matched) == 1 else "Ambiguous" if len(matched) > 1 else
                              "Year discrepancy" if candidates else "Reference not matched",
                              "support": claim["value"].get("support") if claim else "Claim review pending",
                              "evidence": [evidence(file, row["id"], "Citation · " + row["id"])] +
                              [link for item in matched or candidates for link in item["evidence"]]})
    duplicates = Counter((entry["author"], entry["year"]) for entry in entries)
    for entry in entries:
        entry["status"] = "Possible duplicate" if duplicates[(entry["author"], entry["year"])] > 1 else "Matched" if entry["matched"] else "No matching citation"
        if re.search(r"(?:doi:|doi\.org/)", entry["text"], re.I) and not entry["doi"]:
            entry["status"] = "DOI syntax needs review"
    rrl = [row for row in passages if re.search(r"related literature|swine production|wet market", row["section"], re.I)]
    topics = []
    for name, pattern in TOPICS.items():
        matches = [row for row in rrl if re.search(pattern, row["text"], re.I)]
        topics.append({"topic": name, "status": "Mention found" if matches else "Needs review",
                       "evidence": [evidence(file, row["id"]) for row in matches[:3]]})
    total = [item for item in citations if item["status"] != "Matched"]
    findings = []
    if total or any(entry["status"] != "Matched" for entry in entries):
        findings.append(issue("MAN-017", "Check citation and bibliography matches", "warning", [1, 2, 3, 4],
                              f"{len(total)} extracted citation candidates need review.",
                              "Review the bidirectional matches, then verify public metadata and claim support separately.",
                              [item["evidence"][0] for item in total[:6]]))
    return {"entries": entries, "citations": citations, "topics": topics, "findings": findings}


def public_metadata(provider, doi):
    if not DOI.fullmatch(doi):
        raise ValueError("Use a valid public DOI for the lookup.")
    escaped = quote(doi, safe="/")
    with httpx.Client(timeout=10, follow_redirects=False) as client:
        if provider == "crossref":
            response = client.get("https://api.crossref.org/works/" + escaped)
            response.raise_for_status()
            item = response.json()["message"]
            return {"title": (item.get("title") or [""])[0], "doi": item.get("DOI"), "url": item.get("URL"),
                    "year": (item.get("published", {}).get("date-parts") or [[None]])[0][0],
                    "authors": [author.get("family", author.get("name", "")) for author in item.get("author", [])]}
        if provider == "openalex":
            key = environ.get("KIESIS_OPENALEX_KEY")
            response = client.get("https://api.openalex.org/works/https://doi.org/" + escaped,
                                  params={"api_key": key} if key else {})
            response.raise_for_status()
            item = response.json()
            return {"title": item.get("display_name"), "doi": item.get("doi"), "url": item.get("id"),
                    "year": item.get("publication_year"),
                    "authors": [entry["author"].get("display_name") for entry in item.get("authorships", [])]}
        if provider != "pubmed":
            raise ValueError("Choose Crossref, OpenAlex, or PubMed.")
        root = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
        response = client.get(root + "esearch.fcgi", params={"db": "pubmed", "term": doi + "[AID]", "retmode": "json"})
        response.raise_for_status()
        identifiers = response.json()["esearchresult"]["idlist"]
        if len(identifiers) != 1:
            raise ValueError("PubMed could not identify exactly one record for this DOI.")
        identifier = identifiers[0]
        response = client.get(root + "esummary.fcgi", params={"db": "pubmed", "id": identifier, "retmode": "json"})
        response.raise_for_status()
        item = response.json()["result"][identifier]
        return {"title": item.get("title"), "doi": doi, "url": "https://pubmed.ncbi.nlm.nih.gov/" + identifier + "/",
                "year": (item.get("pubdate") or "")[:4], "authors": [author["name"] for author in item.get("authors", [])]}
