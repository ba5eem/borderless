"""Merge the startup research CSV into companies.json.

Usage: python3 -I scripts/import_startups.py data/startups.csv

One row per startup: the columns of the US-citizen research (scripts/import_research.py) plus
Founded, Team size, Funding stage and detail with their sources, and the hiring rule quoted from
where it was read. It can run again: it first undoes its own earlier run. Always run it after
import_research.py, which takes off everything this script added before it starts.

What it does:
  - A row that matches a listed company (website domain, job board or name) adds `startup` to it,
    the company size when that was unknown, and "remote friendly" over an older "hybrid". Where the
    row's remote scope gives another worldwide status, the row's wins, with its quoted hiring rule as
    the evidence. Everything else stays as it is.
  - A row that matches none is added as a company, with the quoted hiring rule as its evidence.
    A row that is not Verified, or does not settle where the company hires from, sets no status and
    gives no evidence; a Rejected or Not remote row is left out (#321).
    Find its job board with `node src/cli.js discover --only <the new ids, printed on stderr>`.
"""
import copy, csv, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import import_research as ir
from seed_common import recount, same_site

CSV = sys.argv[1]
SOURCE = "Borderless startup research"
ADDED_VIA = "startup_research"
UNKNOWN = ("", "unknown")
# The list links one job on someone else's site, or a single posting; the company's own page is followed instead.
CAREERS = {
    "Evaboot": "https://evaboot.com/",
    "Proofline": "https://proofline.sh/careers",
}
BANDS = [(10, "1-10"), (50, "11-50"), (250, "51-250"), (1000, "251-1000"), (5000, "1001-5000"), (10000, "5001-10000")]

def band_of(n):
    return next((name for top, name in BANDS if n <= top), "10000+")

def size_band(text):
    """The size band a team size says, or "unknown" when it could be more than one."""
    t = re.split(r"[(;]", text or "")[0].replace(",", "").strip().lower()
    n = [int(x) for x in re.findall(r"\d+", t)]
    if not n or t.startswith("under"):
        return "unknown"
    # "50+" is already past the band that ends at 50.
    at_least = t.endswith("+") or t.startswith("over")
    if at_least and any(n[0] == top for top, _ in BANDS):
        return "unknown"
    return band_of(n[0]) if band_of(n[0]) == band_of(n[-1]) else "unknown"

def known(v):
    return None if (v or "").strip().lower() in UNKNOWN else v.strip()

def startup_block(r, line):
    founded = known(r["Founded"])
    return {
        "source": SOURCE, "csv_line": line, "checked_on": r["Jobs checked"] or None,
        "founded": int(founded) if founded else None,
        "team_size": known(r["Team size"]),
        "funding_stage": known(r["Funding stage"]),
        "funding_detail": known(r["Funding detail"]),
        "source_url": known(r["Startup source"]),
        "team_source_url": known(r["Team or funding source"]),
    }

def size_of(r):
    band = size_band(r["Team size"])
    if band == "unknown":
        return None
    return {"raw": r["Team size"], "band": band, "other_reported_values": [], "source": known(r["Team or funding source"]), "verified": False}

def own_page(r):
    """Whether the hiring rule was read on the company's own site or its own job board."""
    rule = r["Hiring rule source"]
    return same_site(rule, r["Website"]) or any(k in rule.lower() for k, _ in ir.ATS)

def quote_rule(c, r):
    """Puts the quoted hiring rule and where it was read on the evidence apply_status wrote."""
    wh = c["worldwide_hiring"]
    if not wh["evidence"]:
        return
    e = wh["evidence"][0]
    e.update({"url": r["Hiring rule source"] or e["url"], "region_text": r["Hiring rule (quoted)"] or e["region_text"]})
    if not own_page(r):
        where = ir.dom(r["Hiring rule source"])
        wh["confidence"] = "medium"
        wh["borderless_verified_on"] = None  # not confirmed on its own careers page
        wh["basis"] = wh["basis"].replace("checked against the company's own sources", f"read in its posting on {where}")
        e["claim"] = f"Read in its posting on {where}: {ir.SCOPE_TEXT[r['Remote scope']].lower()}."

def settled(r):
    """Whether the row says where the company hires from, and that was checked: only then is it evidence (#321)."""
    return r["Status"] == "Verified" and r["Remote scope"] in ir.WORLDWIDE | ir.RESTRICTED

def usable(r):
    """A row the research turned down, or an employer that is not remote, is no reason to list or change one."""
    return r["Status"] != "Rejected" and r["Remote scope"] != "Not remote"

def status_of(r):
    return "source_verified_worldwide" if r["Remote scope"] in ir.WORLDWIDE else "likely_region_restricted"

def update_status(c, r, line):
    """The row's worldwide status over an older one, keeping what it replaces for the next run."""
    keep = c.setdefault("before_startups", {})
    for k in ("worldwide_hiring", "data_quality_flags", "us_citizen_research"):
        if k in c:
            keep[k] = copy.deepcopy(c[k])
    ir.SOURCE = SOURCE
    ir.apply_status(c, r, ir.research_block(r, line))
    quote_rule(c, r)
    if c.get("us_citizen_research"):
        c["us_citizen_research"]["remote_scope"] = r["Remote scope"]

def new_company(cid, r, line):
    ir.SOURCE = SOURCE
    r = {**r, "Careers page": CAREERS.get(r["Company"], r["Careers page"])}
    c = ir.new_company(cid, r, ir.research_block(r, line), line)
    c["added_via"] = ADDED_VIA
    c["source_records"] = [{"source": SOURCE, "file": "data/startups.csv", "csv_line": line}]
    if settled(r):
        quote_rule(c, r)
    c["startup"] = startup_block(r, line)
    c["company_size"] = size_of(r) or c["company_size"]
    return c

def main():
    data = json.load(open(ir.SEED, encoding="utf-8"))
    boards = json.load(open(ir.BOARDS, encoding="utf-8"))["companies"]
    rows = [ir.clean(r) for r in csv.DictReader(open(CSV, encoding="utf-8-sig", newline=""))]
    for r in rows:
        r["Checked on"] = r["Jobs checked"]  # a row that sets a status or adds a company needs it (#481)
        if r["Jobs checked"] and not ir.is_day(r["Jobs checked"]):
            sys.exit(f"{r['Company']}: Jobs checked is not a date (YYYY-MM-DD), so nothing was changed.")

    # The day the list is made: the newest check in either file.
    ir.AS_OF = max([data.get("meta", {}).get("generated_on") or "", *(r["Jobs checked"] for r in rows)])

    # Undo an earlier run.
    companies = [c for c in data["companies"] if c.get("added_via") != ADDED_VIA]
    for c in companies:
        c.pop("startup", None)
        c.update(c.pop("before_startups", {}))

    by_dom, by_board, by_name = {}, {}, {}
    for c in companies:
        for u in [c.get("website"), *c.get("additional_websites", [])]:
            if ir.dom(u):
                by_dom.setdefault(ir.dom(u), c)
        for b in boards.get(c["id"], {}).get("boards", []):
            by_board.setdefault((b["platform"], b["token"].lower()), c)
        for n in [c["name"], *c.get("aliases", [])]:
            by_name.setdefault(ir.norm(n), c)

    ids, added, tagged = {c["id"] for c in companies}, [], 0
    updated = skipped = 0
    for i, r in enumerate(rows):
        line = i + 2
        if not usable(r):
            skipped += 1
            continue
        c = by_dom.get(ir.dom(r["Website"])) or by_board.get(ir.board_of(r["Careers page"])) or by_name.get(ir.norm(r["Company"]))
        if c:
            tagged += 1
            c["startup"] = startup_block(r, line)
            size = size_of(r)
            if size and c["company_size"]["band"] == "unknown":
                c.setdefault("before_startups", {})["company_size"] = c["company_size"]
                c["company_size"] = size
            if settled(r) and c["worldwide_hiring"]["status"] != status_of(r):
                update_status(c, r, line)
                updated += 1
            # An older directory called it hybrid; the list quotes its own fully remote roles.
            if (c.get("remote_model") or {}).get("value") == "hybrid" and settled(r) and own_page(r):
                c.setdefault("before_startups", {})["remote_model"] = c["remote_model"]
                c["remote_model"] = {"value": "remote_friendly", "source": SOURCE}
            continue
        cid = base = ir.slugify(re.sub(r"\s*\(.*\)\s*$", "", r["Company"]))
        n = 2
        while cid in ids:
            cid = f"{base}-{n}"; n += 1
        ids.add(cid)
        added.append(new_company(cid, r, line))

    data["companies"] = sorted(companies + added, key=lambda c: c["id"])
    meta = data.setdefault("meta", {})
    meta.setdefault("inputs", {})["startups"] = {
        "file": "data/startups.csv", "rows": len(rows), "matched_listed_companies": tagged, "added_companies": len(added), "statuses_updated": updated,
        "use": "Marks startups, with the year founded, team size and funding and where each was read. A row that gives another worldwide status than the older one replaces it.",
    }
    recount(meta, data["companies"])
    with open(ir.SEED, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(json.dumps({"rows": len(rows), "tagged": tagged, "added": len(added), "status_updated": updated, "skipped": skipped, "total": len(data["companies"])}))
    print(",".join(c["id"] for c in added), file=sys.stderr)

if __name__ == "__main__":
    main()
