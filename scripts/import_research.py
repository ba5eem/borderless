"""Merge the US-citizen research CSV into companies.json.

Usage: python3 -I scripts/import_research.py data/us_citizen_research.csv

The CSV has one row per company: Company, Website, Careers page, Status (Verified, Unconfirmed,
Rejected), Remote scope, US citizens accepted, US citizen living abroad OK, Hiring now, HQ country,
Industry, Opportunity score, Checked on (YYYY-MM-DD). A row without that date stops the import: a date
given for the whole file would claim checks that were never made (#481).
Re-run it with a newer file: it is idempotent, and only replaces what came from an earlier run of this script.
It also takes off everything import_startups.py added, so always run that one after it (#393).

What it does:
  - Matches each row to a listed company by website domain, job-board address or name. Several
    rows for one company keep the best (Verified over Unconfirmed over Rejected, then score).
  - Keeps the row on the company as `us_citizen_research`, for the app's "US citizens abroad"
    answer and filter.
  - A Verified row decides the worldwide status: Worldwide remote, Broad international and
    International contractor become source_verified_worldwide; Regional, Country-restricted and
    Temporary work from anywhere become likely_region_restricted. An Unconfirmed row changes no
    status. Rejected and Not remote rows are left out by scanner/src/curate.js.
  - Adds rows that match no company, except Rejected and Not remote rows and rows with neither a
    website nor a careers page, as new companies. Their job boards are found by
    `node src/cli.js discover --only <ids>` like every other company's.
"""
import csv, datetime, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seed_common import confidence_on, host_of as dom, recount, same_site

CSV = sys.argv[1]
SOURCE = "Borderless US-citizen research"
AS_OF = None  # the day the list is made: the newest check in it (main)
# Another employer with the name of a listed one: matched by website and job board only.
SAME_NAME_ONLY = {"headway.co", "withdouble.com"}
SEED = "companies.json"
BOARDS = "data/job_boards.json"

def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())

def slugify(s):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-") or "company"

BOARD_RES = [
    (re.compile(r"(?:job-boards(?:\.eu)?|boards)\.greenhouse\.io/(?:embed/job_board\?for=)?([^/?#]+)", re.I), "greenhouse"),
    (re.compile(r"jobs\.(?:eu\.)?lever\.co/([^/?#]+)", re.I), "lever"),
    (re.compile(r"jobs\.ashbyhq\.com/([^/?#]+)", re.I), "ashby"),
    (re.compile(r"apply\.workable\.com/([^/?#]+)", re.I), "workable"),
]
def board_of(url):
    for rx, platform in BOARD_RES:
        m = rx.search(url or "")
        if m:
            return (platform, m.group(1).lower())
    return None

ATS = [("greenhouse.io", "Greenhouse"), ("lever.co", "Lever"), ("ashbyhq.com", "Ashby"), ("workable.com", "Workable"),
       ("smartrecruiters.com", "SmartRecruiters"), ("myworkdayjobs.com", "Workday"), ("bamboohr.com", "BambooHR"),
       ("recruitee.com", "Recruitee"), ("teamtailor.com", "Teamtailor"), ("personio", "Personio"), ("breezy.hr", "Breezy HR"),
       ("jobvite.com", "Jobvite"), ("rippling.com", "Rippling ATS"), ("pinpointhq.com", "Pinpoint"), ("dover.com", "Dover"),
       ("join.com", "JOIN"), ("gem.com", "Gem"), ("homerun.co", "Homerun"), ("icims.com", "iCIMS")]
PLATFORMS = [("linkedin.com", "LinkedIn"), ("angel.co", "Wellfound (formerly AngelList Talent)"), ("wellfound.com", "Wellfound"),
             ("ycombinator.com", "Y Combinator Work at a Startup"), ("github.com", "GitHub (repository / README)")]
def detect_ats(url, site):
    u = (url or "").lower()
    if not u:
        return {"platform": None, "kind": "unknown_not_yet_detected", "detected_from": None}
    if same_site(url, site):
        return {"platform": None, "kind": "company_hosted_page", "detected_from": "jobs_url_domain"}
    for k, v in ATS:
        if k in u:
            return {"platform": v, "kind": "ats", "detected_from": "jobs_url_domain"}
    for k, v in PLATFORMS:
        if k in u:
            return {"platform": v, "kind": "external_job_platform", "detected_from": "jobs_url_domain"}
    return {"platform": None, "kind": "unknown_not_yet_detected", "detected_from": None}

WORLDWIDE = {"Worldwide remote", "Broad international", "International contractor"}
RESTRICTED = {"Regional", "Country-restricted", "Temporary work from anywhere"}
BEFORE_KEYS = ("worldwide_hiring", "data_quality_flags", "industry", "careers", "hires_us_citizens")
STATUS_RANK = {"Verified": 2, "Unconfirmed": 1, "Rejected": 0}
EVIDENCE_FLAGS = {"worldwide_evidence_older_than_2024", "worldwide_region_but_source_policy_is_hybrid_review_needed",
                  "worldwide_region_but_source_policy_is_remote_friendly_review_needed", "large_enterprise_remote_roles_often_country_specific"}
SCOPE_TEXT = {
    "Worldwide remote": "Hires remotely worldwide",
    "Broad international": "Hires remotely in many countries",
    "International contractor": "Hires internationally as contractors",
    "Regional": "Hires remotely in some regions only",
    "Country-restricted": "Hires remotely in a few named countries only",
    "Temporary work from anywhere": "Remote within its countries, with a limited time working from anywhere",
}

def score(r):
    try:
        return float(r["Opportunity score"])
    except (KeyError, ValueError):
        return -1.0

def clean(r):
    return {k: (v or "").strip() for k, v in r.items()}

def is_day(s):
    try:
        return datetime.date.fromisoformat(s or "").isoformat() == s
    except ValueError:
        return False

def checked_on(r):
    if not r.get("Checked on"):
        sys.exit(f"{r['Company']} has no date it was checked on (YYYY-MM-DD): nothing was changed.")
    return r["Checked on"]

def research_block(r, line):
    s = score(r)
    return {
        "checked_on": checked_on(r),
        "source": SOURCE,
        "csv_line": line,
        "status": r["Status"],
        "remote_scope": r["Remote scope"] or "Unconfirmed",
        "us_citizens_accepted": r["US citizens accepted"] or "Unknown",
        "us_citizen_abroad_ok": r["US citizen living abroad OK"] or "Unknown",
        "hiring_now": r["Hiring now"] or "unknown",
        "hq_country": None if r["HQ country"] in ("", "unknown") else r["HQ country"].upper(),
        "industry": r["Industry"] or None,
        "opportunity_score": None if s < 0 else s,
        "careers_url": r["Careers page"] or None,
        "website": r["Website"] or None,
    }

def evidence_for(r, res):
    scope = res["remote_scope"]
    abroad = {"Yes": "US citizens living outside the US can apply.", "No (must live in US)": "US citizens must live in the US."}.get(res["us_citizen_abroad_ok"], "")
    return {
        "url": res["careers_url"] or res["website"],
        "source_name": SOURCE,
        "source_type": "owner_research",
        "region_text": SCOPE_TEXT.get(scope, scope),
        "source_updated_at": checked_on(r),
        "claim": f"Checked against the company's own sources: {SCOPE_TEXT.get(scope, scope).lower()}. {abroad}".strip(),
    }

def apply_status(company, r, res):
    """A Verified row sets the worldwide status; anything else leaves it."""
    wh = company.setdefault("worldwide_hiring", {})
    wh["evidence"] = [e for e in wh.get("evidence", []) if e.get("source_type") != "owner_research"]
    if r["Status"] != "Verified" or res["remote_scope"] not in WORLDWIDE | RESTRICTED:
        return
    worldwide = res["remote_scope"] in WORLDWIDE
    wh["status"] = "source_verified_worldwide" if worldwide else "likely_region_restricted"
    # Checked against the company's own sources by Borderless's research: the "high" level
    # (company-owned evidence checked within 90 days), and "medium" once that is longer ago (#393).
    # scanner/src/catalog.ts ages it further by the date below.
    wh["confidence"] = confidence_on(checked_on(r), AS_OF)
    wh["borderless_verified_on"] = checked_on(r)
    wh["source_region"] = "worldwide" if worldwide else "restricted"
    wh["basis"] = (f"{SCOPE_TEXT[res['remote_scope']]}, checked against the company's own sources on {checked_on(r)}. "
                   "Each role can still say otherwise; read the posting.")
    wh["source_last_updated"] = checked_on(r)
    wh["evidence_checked_on"] = checked_on(r)
    wh["evidence"] = [evidence_for(r, res)] + wh["evidence"]
    company["data_quality_flags"] = [f for f in company.get("data_quality_flags", []) if f not in EVIDENCE_FLAGS]

def new_company(cid, r, res, line):
    site = r["Website"] or None
    careers = r["Careers page"] or None
    hires = {"Yes": "Yes", "No": "No"}.get(r["US citizens accepted"], r["US citizens accepted"] or "Unknown")
    c = {
        "id": cid, "name": r["Company"], "aliases": [], "website": site, "additional_websites": [],
        "industry": r["Industry"] or None,
        "company_size": {"raw": "Unknown", "band": "unknown", "other_reported_values": [], "source": None, "verified": False},
        "recognition": {"label": None, "source": None, "verified": False},
        "remote_model": {"value": "fully_remote" if r["Remote scope"] in WORLDWIDE | RESTRICTED else None,
                         "source": SOURCE if r["Remote scope"] in WORLDWIDE | RESTRICTED else None},
        "worldwide_hiring": {
            "status": "requires_verification", "confidence": "unverified",
            "basis": "Found in Borderless research; where it hires from is not settled yet.",
            "source_region": None, "location_restriction_notes": [], "source_last_updated": None,
            "evidence_checked_on": checked_on(r), "borderless_verified_on": None, "evidence": [],
        },
        "hires_us_citizens": {"value": hires, "source": SOURCE, "verified": r["Status"] == "Verified"},
        "careers": {"careers_url": careers or site, "other_jobs_urls": [], "ats": detect_ats(careers, site),
                    "ats_warning": detect_ats(careers, site)["kind"] in ("ats", "external_job_platform")},
        "tech_stack": {"values": [], "source": None, "verified": False},
        "intelligence": {k: None for k in ("engineering_blog", "financial_health", "growth_potential", "headcount_trend",
                                           "compensation", "benefits_notes", "hiring_score", "open_jobs_count", "last_jobs_scan")},
        "data_quality_flags": [] if site else ["no_website_in_research"],
        "source_records": [{"source": SOURCE, "file": "data/us_citizen_research.csv", "csv_line": line}],
        "added_via": "us_citizen_research",
    }
    c["intelligence"].update({"engineering_culture_links": [], "product_releases": [], "news": []})
    if not careers:
        c["data_quality_flags"].append("no_careers_page_in_research")
    apply_status(c, r, res)
    c["us_citizen_research"] = res
    return c

def main():
    global AS_OF
    if len(sys.argv) > 2:
        sys.exit("The date goes into the Checked on column of each row, not here (#481).")
    data = json.load(open(SEED, encoding="utf-8"))
    companies = data["companies"]
    boards = json.load(open(BOARDS, encoding="utf-8"))["companies"]
    rows = [clean(r) for r in csv.DictReader(open(CSV, encoding="utf-8"))]

    undated = [f"line {i + 2} ({r['Company']})" for i, r in enumerate(rows) if not is_day(r.get("Checked on"))]
    if undated or not rows:
        sys.exit(f"{len(undated)} of {len(rows)} rows have no date in Checked on (YYYY-MM-DD), so nothing was changed: " + ", ".join(undated[:10]))
    AS_OF = max(map(checked_on, rows))

    # Undo an earlier run: drop companies it added and the blocks it wrote, so this run starts clean.
    # The startups' own companies go too: import_startups.py makes them anew, and would throw away
    # what a row put on one of them here (#393).
    companies = [c for c in companies if c.get("added_via") not in ("us_citizen_research", "startup_research")]
    for c in companies:
        # import_startups.py ran on top of the last run: take its changes off first, then run it again.
        c.pop("startup", None)
        c.update(c.pop("before_startups", {}))
        if c.get("us_citizen_research", {}).get("source") == SOURCE:  # one written by hand stays
            del c["us_citizen_research"]
        before = c.pop("before_us_citizen_research", None)
        if before:
            c.update(before)
    by_dom, by_board, by_name = {}, {}, {}
    for c in companies:
        for u in [c.get("website"), *c.get("additional_websites", [])]:
            if dom(u):
                by_dom.setdefault(dom(u), c["id"])
        for b in boards.get(c["id"], {}).get("boards", []):
            by_board.setdefault((b["platform"], b["token"].lower()), c["id"])
        for u in [c.get("careers", {}).get("careers_url"), *c.get("careers", {}).get("other_jobs_urls", [])]:
            if board_of(u):
                by_board.setdefault(board_of(u), c["id"])
        for n in [c["name"], *c.get("aliases", []), re.sub(r"\s*\(.*\)\s*$", "", c["name"])]:
            if norm(n):
                by_name.setdefault(norm(n), c["id"])

    def match(r):
        return (by_dom.get(dom(r["Website"])) if r["Website"] else None) \
            or (by_board.get(board_of(r["Careers page"])) if board_of(r["Careers page"]) else None) \
            or (None if dom(r["Website"]) in SAME_NAME_ONLY else
                by_name.get(norm(r["Company"])) or by_name.get(norm(re.sub(r"\s*\(.*\)\s*$", "", r["Company"]))))

    def better(a, b):
        return (STATUS_RANK.get(a[1]["Status"], 0), score(a[1])) > (STATUS_RANK.get(b[1]["Status"], 0), score(b[1]))

    matched, fresh = {}, {}
    for i, r in enumerate(rows):
        line = i + 2
        cid = match(r)
        if cid:
            if cid not in matched or better((line, r), matched[cid]):
                matched[cid] = (line, r)
            continue
        key = dom(r["Website"]) or (":".join(board_of(r["Careers page"])) if board_of(r["Careers page"]) else "") or norm(r["Company"])
        if key not in fresh or better((line, r), fresh[key]):
            fresh[key] = (line, r)

    byid = {c["id"]: c for c in companies}
    for cid, (line, r) in matched.items():
        c = byid[cid]
        # What this script may change, kept so the next run starts from the original.
        c["before_us_citizen_research"] = json.loads(json.dumps({k: c.get(k) for k in BEFORE_KEYS}))
        res = research_block(r, line)
        c["us_citizen_research"] = res
        apply_status(c, r, res)
        if r["Industry"] and not c.get("industry"):
            c["industry"] = r["Industry"]
        careers = c.setdefault("careers", {})
        if r["Careers page"] and r["Careers page"] not in [careers.get("careers_url"), *careers.get("other_jobs_urls", [])]:
            careers.setdefault("other_jobs_urls", []).append(r["Careers page"])
        if r["US citizens accepted"] in ("Yes", "No", "Conditional", "Depends on role"):
            c["hires_us_citizens"] = {"value": r["US citizens accepted"], "source": SOURCE, "verified": r["Status"] == "Verified"}

    ids = set(byid)
    added = []
    skipped = {"rejected": 0, "not_remote": 0, "nothing_to_follow": 0}
    for key, (line, r) in sorted(fresh.items(), key=lambda kv: kv[1][0]):
        if r["Status"] == "Rejected":
            skipped["rejected"] += 1; continue
        if r["Remote scope"] == "Not remote":
            skipped["not_remote"] += 1; continue
        if not r["Website"] and not r["Careers page"]:
            skipped["nothing_to_follow"] += 1; continue
        cid = base = slugify(r["Company"])
        n = 2
        while cid in ids:
            cid = f"{base}-{n}"; n += 1
        ids.add(cid)
        added.append(new_company(cid, r, research_block(r, line), line))

    companies = sorted(companies + added, key=lambda c: c["id"])
    data["companies"] = companies
    meta = data.setdefault("meta", {})
    meta.setdefault("inputs", {})["us_citizen_research"] = {
        "file": "data/us_citizen_research.csv", "checked_on": AS_OF, "rows": len(rows),
        "matched_listed_companies": len(matched), "added_companies": len(added), "rows_not_added": skipped,
        "use": "US-citizen eligibility (accepted, living abroad), remote scope and hiring status per company. "
               "A Verified row sets the worldwide status; Rejected and Not remote rows are left out (scanner/src/curate.js).",
    }
    meta["generated_on"] = AS_OF
    meta.setdefault("confidence_definitions", {})["high"] = (
        "Evidence from the company itself (careers page or job posts) checked by Borderless within 90 days: "
        "the Verified rows of the US-citizen research.")
    meta["confidence_definitions"]["medium"] = (
        "Company-specific curated source updated in 2024 or later, or a check of the company's own sources more than 90 days old.")
    recount(meta, companies)
    with open(SEED, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(json.dumps({"rows": len(rows), "matched": len(matched), "added": len(added), "skipped": skipped, "total": len(companies)}))
    print(",".join(c["id"] for c in added), file=sys.stderr)

if __name__ == "__main__":
    main()
