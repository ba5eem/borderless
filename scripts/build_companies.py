"""Build companies.json from the input CSV + the remoteintech/remote-jobs source repo.
Usage: python3 -I build_companies.py <csv> <remoteintech companies dir> <remoteintech commit> <out> [YYYY-MM-DD]

The last argument is the day the sources were read, for a rebuild of an older list. Default: today.
"""
import csv, json, os, re, sys, datetime
from urllib.parse import urlparse
import yaml

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seed_common import host_of as dom, recount, same_site

CSV, RIT_DIR, RIT_COMMIT, OUT = sys.argv[1:5]
TODAY = datetime.date.fromisoformat(sys.argv[5]).isoformat() if len(sys.argv) > 5 else datetime.date.today().isoformat()

def slugify(s):
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")

# ---------- remoteintech profiles ----------
rit = {}
for fn in os.listdir(RIT_DIR):
    if not fn.endswith(".md"):
        continue
    txt = open(os.path.join(RIT_DIR, fn), encoding="utf-8").read()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", txt, re.S)
    if not m:
        continue
    fm = yaml.safe_load(m.group(1)) or {}
    body = m.group(2)
    rm = re.search(r"^## Region\s*\n(.*?)(?=^## |\Z)", body, re.S | re.M)
    region_text = re.sub(r"\s+", " ", rm.group(1)).strip() if rm else ""
    fm["_region_text"] = region_text
    rit[fm.get("slug") or fn[:-3]] = fm

# ---------- source classification ----------
SOURCE_NAMES = {
    "remoteintech.company": ("Remote In Tech (remoteintech/remote-jobs)", "curated_company_profile"),
    "github.com": ("yanirs/established-remote list", "curated_list"),
    "lets-code.co.in": ("lets-code.co.in 'Top 100 remote hiring companies worldwide 2026' blog", "aggregator_listicle"),
    "zapier.com": ("Zapier blog 'companies hiring remote workers'", "aggregator_listicle"),
    "remotivated.com": ("Remotivated best-remote-companies directory", "aggregator_directory"),
    "workingnomads.com": ("Working Nomads companies directory", "aggregator_directory"),
    "jobgether.com": ("Jobgether blog 'top remote employers 2026'", "aggregator_listicle"),
    "flexjobs.com": ("FlexJobs list", "aggregator_listicle"),
    "euremotejobs.com": ("EU Remote Jobs list (Europe-focused)", "aggregator_listicle_regional"),
    "levels.fyi": ("Levels.fyi benefits page", "aggregator_directory"),
    "indeed.com": ("Indeed", "job_board"),
    "weworkremotely.com": ("We Work Remotely", "job_board"),
    "builtin.com": ("Built In", "aggregator_directory"),
    "jobglance.app": ("Jobglance", "aggregator_listicle"),
    "wearerevamped.com": ("We Are Revamped", "aggregator_listicle"),
    "sailonchain.com": ("Sail On Chain", "aggregator_listicle"),
    "matcha.fm": ("matcha.fm", "aggregator_listicle"),
}

ATS = [
    ("greenhouse.io", "Greenhouse"), ("lever.co", "Lever"), ("ashbyhq.com", "Ashby"),
    ("workable.com", "Workable"), ("smartrecruiters.com", "SmartRecruiters"),
    ("myworkdayjobs.com", "Workday"), ("bamboohr.com", "BambooHR"), ("recruitee.com", "Recruitee"),
    ("teamtailor.com", "Teamtailor"), ("personio", "Personio"), ("breezy.hr", "Breezy HR"),
    ("jazzhr.com", "JazzHR"), ("applytojob.com", "JazzHR"), ("icims.com", "iCIMS"),
    ("taleo.net", "Oracle Taleo"), ("successfactors", "SAP SuccessFactors"), ("jobvite.com", "Jobvite"),
    ("pinpointhq.com", "Pinpoint"), ("homerun.co", "Homerun"), ("dover.com", "Dover"),
    ("rippling.com", "Rippling ATS"), ("gem.com", "Gem"), ("comeet", "Comeet"),
]
JOB_PLATFORMS = [("linkedin.com", "LinkedIn"), ("angel.co", "Wellfound (formerly AngelList Talent)"),
                 ("wellfound.com", "Wellfound"), ("github.com", "GitHub (repository / README)")]

def detect_ats(url, site=""):
    u = url.lower()
    if same_site(url, site):
        return {"platform": None, "kind": "company_hosted_page", "detected_from": "jobs_url_domain"}
    for k, v in ATS:
        if k in u:
            return {"platform": v, "kind": "ats", "detected_from": "jobs_url_domain"}
    for k, v in JOB_PLATFORMS:
        if k in u:
            return {"platform": v, "kind": "external_job_platform", "detected_from": "jobs_url_domain"}
    return {"platform": None, "kind": "unknown_not_yet_detected", "detected_from": None}

def size_band(raw):
    s = raw.replace(",", "").replace("~", "").strip()
    if s.lower() == "unknown":
        return "unknown"
    nums = [int(x) for x in re.findall(r"\d+", s)]
    if not nums:
        return "unknown"
    lo = nums[0]
    hi = nums[-1] if len(nums) > 1 else (None if s.endswith("+") else lo)
    ref = hi if hi is not None else lo
    if s.endswith("+"):
        ref = lo + 1  # "10,000+" means more than 10,000
    if ref <= 10: return "1-10"
    if ref <= 50: return "11-50"
    if ref <= 250: return "51-250"
    if ref <= 1000: return "251-1000"
    if ref <= 5000: return "1001-5000"
    if ref <= 10000: return "5001-10000"
    return "10000+"

# ---------- duplicates (manually reviewed) ----------
# canonical name -> list of duplicate names (all rows are kept under source_records)
DUPLICATES = {
    "37signals": {"dupes": ["Basecamp"], "reason": "Same legal entity. Basecamp LLC renamed itself back to 37signals in 2022; basecamp.com is one of its products. Both rows point at the same employer."},
    "Consensys": {"dupes": ["ConsenSys Inc"], "reason": "Same company. consensys.net is the older domain; consensys.io is current."},
    "Block (Square / Cash App)": {"dupes": ["Square"], "reason": "Square, Inc. renamed itself Block, Inc. in 2021; Square is a business unit of Block. Square's careers page lives under Block."},
    "YNAB": {"dupes": ["You Need A Budget"], "reason": "Same company. youneedabudget.com is the older domain of ynab.com."},
    "Platform.sh (Upsun)": {"dupes": ["Platform.sh"], "reason": "Same company. Platform.sh rebranded as Upsun; the plain row uses an http:// legacy URL."},
}
DUPE_TO_CANON = {d: c for c, v in DUPLICATES.items() for d in v["dupes"]}

# The CSV has these under an older name or site, and the US-citizen research has them under the newer one. The
# newer name, site and careers page go on the older entry, which keeps its id and its source records: then
# import_research.py finds it by its site and puts the newer evidence on it, in place of a second entry (#497).
# "merged_id" is the id that second entry had. web/merged.ts moves what people saved under it: keep MERGED_IDS there in step.
SAME_CAREERS = "Its old careers address leads to the same careers page as the newer entry's."
RENAMED = {
    "messagebird": {"name": "Bird (formerly MessageBird)", "url": "https://bird.com", "jobs url": "https://bird.com/careers",
                    "merged": "Bird (formerly MessageBird)", "merged_id": "bird-formerly-messagebird", "reason": SAME_CAREERS},
    "ReCharge Payments": {"name": "Recharge", "url": "https://getrecharge.com/", "jobs url": "https://getrecharge.com/careers/",
                          "merged": "Recharge", "merged_id": "recharge", "reason": "Both entries gave the same careers page."},
    "CartoDB": {"name": "CARTO", "url": "https://carto.com", "jobs url": "https://carto.com/careers/",
                "merged": "CARTO", "merged_id": "carto", "reason": SAME_CAREERS + " Both had the same job board (Pinpoint, carto)."},
    "Codelathe": {"name": "FileCloud (CodeLathe)", "url": "https://www.filecloud.com/", "jobs url": "https://www.filecloud.com/careers/",
                  "merged": "FileCloud (CodeLathe)", "merged_id": "filecloud-codelathe", "reason": SAME_CAREERS,
                  "remote_model": {"value": "fully_remote", "source": "Borderless US-citizen research"}},
    "Xapo": {"name": "Xapo Bank", "url": "https://www.xapobank.com/", "jobs url": "https://www.xapobank.com/en/careers",
             "merged": "Xapo Bank", "merged_id": "xapo-bank", "reason": SAME_CAREERS},
}

# related but distinct entities (not merged)
RELATED = [
    {"names": ["Slack", "Salesforce"], "relationship": "Slack is a Salesforce subsidiary (acquired 2021). Hiring may run through Salesforce's Workday instance. Kept as separate records."},
    {"names": ["Trust Wallet", "Binance"], "relationship": "Trust Wallet is owned by Binance. Kept separate."},
    {"names": ["Hotjar (Contentsquare)"], "relationship": "Hotjar was acquired by Contentsquare; jobs URL points to careers.contentsquare.com. Worldwide status may have changed after acquisition."},
    {"names": ["Circle (Community Platform)", "Circle Internet (USDC)", "CircleCI"], "relationship": "Three unrelated companies with similar names. Not duplicates."},
    {"names": ["Travis", "Travis CI"], "relationship": "Unrelated companies (travistravis.co is a design studio; Travis CI is the CI service). Not duplicates."},
    {"names": ["Convert", "Kit (formerly ConvertKit)", "Grow & Convert"], "relationship": "Unrelated companies with similar names. Not duplicates."},
    {"names": ["Remote", "RemoteMore"], "relationship": "Unrelated companies. Not duplicates."},
    {"names": ["Cloudbeds", "CloudBees"], "relationship": "Unrelated companies. Not duplicates."},
    {"names": ["X-Team", "CREEX TEAM"], "relationship": "Unrelated companies. Not duplicates."},
    {"names": ["Pitch", "Pitchup.com"], "relationship": "Unrelated companies. Not duplicates."},
]

rows = list(csv.DictReader(open(CSV, encoding="utf-8")))
groups = {}
order = []
for i, r in enumerate(rows):
    name = r["company name"].strip()
    canon = DUPE_TO_CANON.get(name, name)
    if canon not in groups:
        groups[canon] = []
        order.append(canon)
    groups[canon].append((i + 2, r))  # csv line number (header is line 1)

def rit_for(proof_url):
    if "remoteintech.company/company/" not in proof_url:
        return None, None
    slug = proof_url.rstrip("/").split("/")[-1]
    return slug, rit.get(slug)

REGION_LABEL = {
    "worldwide": "Worldwide", "americas": "Americas only", "europe": "Europe only",
    "americas-europe": "Americas + Europe", "asia-pacific": "Asia-Pacific only", "other": "Other / specific countries",
}
REMOTE_MODEL = {"fully-remote": "fully_remote", "remote-first": "remote_first",
                "remote-friendly": "remote_friendly", "hybrid": "hybrid"}

companies = []
for canon in order:
    recs = groups[canon]
    primary = next((r for ln, r in recs if r["company name"].strip() == canon), recs[0][1])
    renamed = RENAMED.get(canon, {})
    primary = {**primary, **{k: renamed[k] for k in ("url", "jobs url") if k in renamed}}
    evidence, flags, restriction_notes = [], [], []
    rit_profile, region, remote_model, techs, rit_updated = None, None, None, [], None
    for ln, r in recs:
        p = r["proof they hire globally url"].strip()
        d = dom(p)
        sname, stype = SOURCE_NAMES.get(d, (d, "other"))
        if same_site(p, r["url"]):
            stype = "company_owned_page"; sname = "Company's own website"
        ev = {"url": p, "source_name": sname, "source_type": stype, "from_csv_line": ln}
        slug, prof = rit_for(p)
        if slug is not None:
            if prof is None:
                ev["lookup_result"] = "profile_not_found_in_source_repo"
                flags.append("proof_profile_missing_from_remoteintech")
            else:
                if rit_profile is None or str(prof.get("updatedAt") or "") > str(rit_profile.get("updatedAt") or ""):
                    rit_profile = prof
                ev["lookup_result"] = "profile_found"
                ev["region_field"] = prof.get("region")
                ev["region_text"] = prof.get("_region_text") or None
                ev["source_updated_at"] = str(prof.get("updatedAt")) if prof.get("updatedAt") else None
                ev["source_added_at"] = str(prof.get("addedAt")) if prof.get("addedAt") else None
                ev["claim"] = f"Profile lists region: {REGION_LABEL.get(prof.get('region'), prof.get('region'))}"
        else:
            ev["claim"] = "Company appears on a list of remote / globally hiring employers. List inclusion is not per-company evidence of worldwide eligibility."
        evidence.append(ev)

    if rit_profile:
        region = rit_profile.get("region")
        remote_model = REMOTE_MODEL.get(rit_profile.get("remote_policy"))
        techs = rit_profile.get("technologies") or []
        rit_updated = str(rit_profile.get("updatedAt")) if rit_profile.get("updatedAt") else None
        if region and region != "worldwide":
            restriction_notes.append(f"Remote In Tech lists region '{REGION_LABEL.get(region, region)}'" + (f": \"{rit_profile['_region_text']}\"" if rit_profile.get("_region_text") else "") + ".")

    stypes = {e["source_type"] for e in evidence}
    # ---- worldwide status ----
    if region == "worldwide":
        status = "source_verified_worldwide"
        upd = rit_updated or "0000"
        if upd >= "2024-01-01":
            confidence = "medium"
        else:
            confidence = "low"
            flags.append("worldwide_evidence_older_than_2024")
        basis = "A company-specific curated profile (Remote In Tech) states region: Worldwide. Secondary source; not yet re-checked against the company's live careers page."
    elif region and region != "worldwide":
        status = "likely_region_restricted"
        confidence = "medium" if (rit_updated or "0") >= "2024-01-01" else "low"
        basis = "The company-specific source used as 'proof' lists a restricted region, contradicting the CSV's worldwide claim."
    elif "company_owned_page" in stypes:
        status = "requires_verification"
        confidence = "low"
        basis = "Proof link is on the company's own website, but its wording has not been reviewed yet. Candidate for quick promotion to verified."
    elif "aggregator_listicle_regional" in stypes:
        status = "likely_region_restricted"
        confidence = "low"
        basis = "Only evidence is a Europe-focused remote list; suggests Europe-only hiring."
        restriction_notes.append("Listed only on a Europe-focused remote-jobs list; worldwide eligibility not shown.")
    else:
        status = "requires_verification"
        confidence = "unverified"
        basis = "Only evidence is inclusion in a generic remote-company list or directory. Generic 'remote' is not treated as worldwide."

    if status == "source_verified_worldwide" and remote_model in ("hybrid", "remote_friendly"):
        flags.append("worldwide_region_but_source_policy_is_" + remote_model + "_review_needed")
    band = size_band(primary["company size"])
    if band in ("5001-10000", "10000+") and status == "requires_verification":
        flags.append("large_enterprise_remote_roles_often_country_specific")

    jobs_url = primary["jobs url"].strip()
    ats = detect_ats(jobs_url, primary["url"])
    if dom(jobs_url) == dom(primary["url"]) and urlparse(jobs_url).path.strip("/") == "":
        flags.append("jobs_url_is_homepage_no_careers_page_found")
    if ats["kind"] == "external_job_platform":
        flags.append("no_direct_careers_page_jobs_url_is_third_party_platform")
    if primary["url"].startswith("http://"):
        flags.append("website_uses_http")
    if primary["company size"].strip().lower() == "unknown":
        flags.append("company_size_unknown")
    if len(recs) > 1:
        flags.append("merged_duplicate_rows")

    aliases = sorted({r["company name"].strip() for ln, r in recs} - {canon})
    if canon == "Block (Square / Cash App)":
        aliases += ["Block, Inc.", "Cash App"]
    if canon == "Kit (formerly ConvertKit)":
        aliases += ["ConvertKit"]
    if renamed and canon.lower() != renamed["name"].lower():
        aliases.append(canon)

    c = {
        "id": slugify(canon),
        "name": renamed.get("name", canon),
        "aliases": aliases,
        "website": primary["url"].strip(),
        "additional_websites": sorted({r["url"].strip() for ln, r in recs} - {primary["url"].strip()}),
        "industry": None,
        "company_size": {"raw": primary["company size"].strip(),
                          "band": band,
                          "other_reported_values": sorted({r["company size"].strip() for ln, r in recs} - {primary["company size"].strip()}),
                          "source": "input_csv", "verified": False},
        "recognition": {"label": primary["is the company well known or not"].strip(), "source": "input_csv", "verified": False},
        "remote_model": renamed.get("remote_model") or {"value": remote_model, "source": "remoteintech" if remote_model else None},
        "worldwide_hiring": {
            "status": status,
            "confidence": confidence,
            "basis": basis,
            "source_region": region,
            "location_restriction_notes": restriction_notes,
            "source_last_updated": rit_updated,
            "evidence_checked_on": TODAY,
            "borderless_verified_on": None,
            "evidence": evidence,
        },
        "hires_us_citizens": {"value": primary["do they hire US citizen"].strip(), "source": "input_csv", "verified": False,
                               "note": "Every CSV row says 'Yes'; treated as an unverified claim."},
        "careers": {"careers_url": jobs_url,
                     "other_jobs_urls": sorted({r["jobs url"].strip() for ln, r in recs} - {jobs_url}),
                     "ats": ats,
                     "ats_warning": ats["kind"] in ("ats", "external_job_platform")},
        "tech_stack": {"values": techs, "source": "remoteintech" if techs else None, "verified": False},
        # Placeholders for intelligence layers (to be filled by later phases; null = not yet collected, never guessed)
        "intelligence": {
            "engineering_blog": None, "engineering_culture_links": [], "product_releases": [], "news": [],
            "financial_health": None, "growth_potential": None, "headcount_trend": None,
            "compensation": None, "benefits_notes": None,
            "hiring_score": None, "open_jobs_count": None, "last_jobs_scan": None,
        },
        "data_quality_flags": sorted(set(flags)),
        "source_records": [dict(csv_line=ln, **{k: v for k, v in r.items()}) for ln, r in recs],
    }
    companies.append(c)

companies.sort(key=lambda c: c["name"].lower())
out = {
    "meta": {
        "dataset": "Borderless company seed list",
        "schema_version": "0.1.0",
        "generated_on": TODAY,
        "inputs": {
            "csv": {"file": "global_hiring_companies.csv", "rows": len(rows),
                     "columns": list(rows[0].keys())},
            "remoteintech": {"repo": "https://github.com/remoteintech/remote-jobs", "commit": RIT_COMMIT,
                              "profiles_in_repo": len(rit),
                              "use": "Region, remote policy, technologies and updatedAt for companies whose proof URL is a remoteintech.company profile."},
        },
        "counts": {
            "csv_rows": len(rows),
            "unique_companies": len(companies),
            "duplicate_rows_merged": len(rows) - len(companies),
        },
        "status_definitions": {
            "source_verified_worldwide": "A company-specific source explicitly states worldwide hiring. Source-verified only: Borderless has not yet re-checked the live careers page (borderless_verified_on is null).",
            "likely_region_restricted": "A company-specific or regional source says hiring is limited to certain regions or countries. Not worldwide unless re-verified.",
            "requires_verification": "No company-specific worldwide evidence yet. Most often the company is only on a generic 'remote companies' list.",
        },
        "confidence_definitions": {
            "high": "Reserved for evidence from the company itself (careers page or job posts) checked by Borderless within 90 days. No record has this yet.",
            "medium": "Company-specific curated source updated in 2024 or later.",
            "low": "Company-specific source last updated before 2024, an unread company-owned page, or a regional list.",
            "unverified": "Generic list inclusion only.",
        },
        "null_policy": "null or [] means 'not collected yet'. Values are never guessed. Fields marked verified:false come from the input CSV unchanged.",
    },
    "duplicates": [
        {"canonical": c, "merged": v["dupes"], "reason": v["reason"]} for c, v in DUPLICATES.items()
    ] + [
        {"canonical": v["name"], "id": slugify(c), "merged": [v["merged"]], "merged_ids": [v["merged_id"]], "reason": v["reason"]} for c, v in RENAMED.items()
    ],
    "related_entities_not_merged": RELATED,
    "companies": companies,
}
recount(out["meta"], companies)
json.dump(out, open(OUT, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print(json.dumps(out["meta"]["counts"], indent=1))
