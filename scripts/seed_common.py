"""What the three scripts that write companies.json share: whose site a URL is on, how long a
check counts as "high" confidence, and the counts in `meta`. Standard library only (#393).
"""
import datetime, re
from collections import Counter
from urllib.parse import urlparse

# Names under which anyone can register their own, so one more label says whose site it is.
# Not the whole Public Suffix List (https://publicsuffix.org), which would be a dependency that goes
# stale: the two-part country endings employers use, and the hosts that give each customer a subdomain.
# One missing here counts two companies under it as one site: add it.
SHARED_SUFFIXES = set("""
ac.uk co.uk ltd.uk me.uk net.uk org.uk plc.uk
com.au edu.au net.au org.au   ac.nz co.nz net.nz org.nz
co.in net.in org.in   com.bd com.np com.pk
ac.jp co.jp ne.jp or.jp   co.kr or.kr   com.cn com.hk com.tw
co.id or.id   co.th com.kh com.my com.ph com.sg com.vn
ac.il co.il org.il   com.eg com.lb com.sa com.tr
ac.za co.za org.za   co.ke co.tz co.ug com.gh com.ng
com.ar com.bo com.br net.br org.br com.co com.ec com.mx com.pe com.py com.uy com.ve co.cr
com.cy com.es com.gr com.mt com.pl com.pt com.ua   co.at   co.hu
blogspot.com carrd.co framer.website github.io gitlab.io herokuapp.com netlify.app notion.site
pages.dev super.site vercel.app webflow.io wixsite.com wordpress.com
""".split())

def host_of(u):
    try:
        d = urlparse((u or "").strip()).netloc.lower()
    except ValueError:
        return ""
    return re.sub(r"^www\.", "", d.split(":")[0])

def site_of(u):
    """The registrable domain: careers.acme.co.uk and acme.co.uk are both acme.co.uk."""
    parts = host_of(u).rstrip(".").split(".")
    return ".".join(parts[-3:] if ".".join(parts[-2:]) in SHARED_SUFFIXES else parts[-2:])

def same_site(a, b):
    """Whether two URLs are on one owner's domain. No address is on nobody's."""
    return bool(site_of(a)) and site_of(a) == site_of(b)

FRESH_DAYS = 90  # how long a check counts as "high", as in scanner/src/catalog.ts (PROJECT.md §11)

def confidence_on(checked, as_of):
    """What evidence from the company itself is worth on a day: an older check is worth less."""
    try:
        age = (datetime.date.fromisoformat(as_of) - datetime.date.fromisoformat(checked)).days
    except (TypeError, ValueError):
        return "medium"  # a date that cannot be read is not fresh
    return "high" if age <= FRESH_DAYS else "medium"

def recount(meta, companies):
    """Counts of the list as it is now. The CSV's own (csv_rows, duplicate_rows_merged) stay as they are."""
    counted = lambda values: dict(Counter(values).most_common())
    meta.setdefault("counts", {}).update({
        "unique_companies": len(companies),
        "worldwide_status": counted(c["worldwide_hiring"]["status"] for c in companies),
        "confidence": counted(c["worldwide_hiring"]["confidence"] for c in companies),
        "ats_or_platform": counted(c["careers"]["ats"]["platform"] or c["careers"]["ats"]["kind"] for c in companies),
        "data_quality_flags": counted(f for c in companies for f in c.get("data_quality_flags", [])),
    })
