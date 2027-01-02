// Job board adapters. Each platform has:
//   patterns: regexes that find the board's token in a URL or in page HTML
//   fetchJobs(token): reads the platform's public job feed and returns normalized postings
//
// A normalized posting:
//   { externalId, title, url (http or https, else null), location, departments[], workplace ('remote'|'hybrid'|'onsite'|null),
//     description (plain text, may be ''), postedAt (ISO string or null), raw }

import { getJson, getHtml, postJson } from '../http.ts';
import { htmlToText, decodeEntities, elements } from '../text.ts';
import type { IsoTime, StatusError, Workplace } from '../../../web/types.ts';
import type { AdapterJobs, BoardJobs, BoardRef, Platform, ReadOptions } from '../types.ts';

// What each platform sends, as far as it is read here. Everything is optional: job boards change
// their feeds without notice.
type Id = string | number;
type Text = string | null;
type Named = { name?: Text } | null;
type Labelled = { label?: Text } | null;
interface GreenhouseJob {
  id?: Id; title?: Text; absolute_url?: Text; location?: Named; departments?: { name?: Text }[] | null; content?: Text;
  first_published?: Text; updated_at?: Text; [more: string]: unknown;
}
interface LeverJob {
  id?: Id; text?: Text; hostedUrl?: Text; lists?: { text?: Text; content?: Text }[] | null;
  categories?: { location?: Text; allLocations?: Text[] | null; department?: Text; team?: Text; [more: string]: unknown } | null;
  workplaceType?: Text; country?: Text; descriptionPlain?: Text; additionalPlain?: Text; createdAt?: number | string | null;
}
interface AshbyJob {
  id?: Id; title?: Text; jobUrl?: Text; isListed?: boolean; location?: Text; secondaryLocations?: { location?: Text }[] | null;
  department?: Text; team?: Text; workplaceType?: Text; isRemote?: boolean | null; descriptionPlain?: Text; descriptionHtml?: Text;
  publishedAt?: Text; address?: unknown; employmentType?: Text; compensation?: { compensationTierSummary?: Text } | null;
}
interface WorkableJob {
  id?: Id; shortcode?: Text; code?: Text; title?: Text; url?: Text; shortlink?: Text; application_url?: Text;
  locations?: { hidden?: boolean; city?: Text; region?: Text; country?: Text }[] | null; city?: Text; state?: Text; country?: Text;
  department?: Text; function?: Text; telecommuting?: boolean | null; workplace?: Text; description?: Text;
  published_on?: Text; created_at?: Text; employment_type?: Text;
}
interface RecruiteeJob {
  id?: Id; status?: Text; title?: Text; careers_url?: Text; location?: Text; locations?: { name?: Text }[] | null; department?: Text;
  remote?: boolean | null; hybrid?: boolean | null; on_site?: boolean | null; description?: Text; requirements?: Text;
  published_at?: Text; created_at?: Text; country_code?: Text;
}
interface SmartRecruitersJob {
  id?: Id; name?: Text; department?: Labelled; function?: Labelled; releasedDate?: Text; typeOfEmployment?: Labelled;
  location?: { fullLocation?: Text; city?: Text; region?: Text; country?: Text; remote?: boolean; hybrid?: boolean } | null;
}
interface BreezyJob {
  id?: Id; friendly_id?: Text; name?: Text; url?: Text; department?: Text; published_date?: Text; type?: Named;
  location?: { name?: Text; city?: Text; country?: Named; is_remote?: boolean } | null;
}
interface WorkdayJob { externalPath?: Text; title?: Text; locationsText?: Text; remoteType?: Text; bulletFields?: unknown; postedOn?: Text }
interface RipplingJob { uuid?: Id; name?: Text; url?: Text; workLocation?: Labelled; department?: Labelled }
interface BambooPlace { city?: Text; state?: Text; province?: Text; country?: Text }
interface BambooJob {
  id?: Id; jobOpeningName?: Text; location?: BambooPlace | null; atsLocation?: BambooPlace | null; departmentLabel?: Text;
  isRemote?: boolean | null; locationType?: unknown; employmentStatusLabel?: Text;
}
interface PinpointJob {
  id?: Id; title?: Text; url?: Text; location?: { city?: Text; name?: Text; province?: Text; country?: Text } | null;
  job?: { department?: Named; division?: Named } | null; workplace_type?: Text; description?: Text; key_responsibilities?: Text;
  skills_knowledge_expertise?: Text; benefits?: Text; compensation_visible?: boolean; compensation?: unknown; employment_type?: Text;
}
interface GemJob {
  id?: Id; absolute_url?: Text; title?: Text; location?: Named; departments?: { name?: Text }[] | null; location_type?: Text;
  content?: Text; first_published_at?: Text; created_at?: Text; updated_at?: Text;
}

// Tokens that show up in these URL shapes but are never a company's board.
const NOT_A_TOKEN = new Set([
  'embed', 'js', 'api', 'www', 'jobs', 'apply', 'careers', 'job_board', 'boards', 'v0', 'v1',
  'postings', 'j', 'static', 'wday', 'job', 'feed', 'careers-api', 'assets', 'cdn', 'app', 'help', 'support', 'blog', 'en', 'de', 'fr',
]);

/** A job's id as text, '' when the feed gives none: as "undefined" it would pass for one (#550). */
const idStr = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const isoOrNull = (v: unknown): IsoTime | null => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(typeof v === 'number' ? v : String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// Hybrid is checked first: "Hybrid Remote" or "Remote / Hybrid" still asks for office days (#134).
export const workplaceFrom = (v: unknown): Workplace | null => {
  const s = String(v ?? '').toLowerCase();
  if (!s) return null;
  if (s.includes('hybrid')) return 'hybrid';
  if (s.includes('remote') || s === 'fully' || s === 'true') return 'remote';
  if (s.includes('onsite') || s.includes('on-site') || s.includes('office') || s === 'none') return 'onsite';
  return null;
};

/** Placeholder parts some boards fill in ("BLANK,BLANK,Multiple Locations", #174) are dropped. */
export function cleanLocation(v: unknown): string {
  const s = String(v ?? '');
  const junk = (x: string) => /^(blank|null|undefined|n\/?a|-+)$/i.test(x.trim());
  const parts = s.split(',');
  if (!parts.some(junk)) return s; // untouched unless there is a placeholder, so nothing else changes
  return parts.map((x) => x.trim()).filter((x) => x && !junk(x)).join(', ');
}

const uniq = (arr: (string | null | undefined)[]) => [...new Set(arr.filter(Boolean))] as string[];

const WORKDAY_CAP = 2000;
// Teamtailor's feed seems to stop at 100: the three largest boards here list exactly that many, and no other
// system's boards pile up there. How to ask it for the next hundred is not known, so a feed of exactly 100 counts as cut short (#455).
const TEAMTAILOR_PAGE = 100;

// A maintenance page or an error message can come with status 200. Read as "no jobs" it closed the board's
// roles (#457), so a reply that is not the list this platform sends is a failed read. An empty list is fine.
const NOT_A_LIST = 'The reply is not a list of jobs';
function listOf<T>(list: unknown): T[] {
  if (!Array.isArray(list)) throw new Error(NOT_A_LIST);
  return list;
}
/** The entries of an RSS or Atom feed. `cut`: the feed is longer than what was read. */
async function feedEntries(url: string, name: 'item' | 'entry'): Promise<{ entries: string[]; cut: boolean }> {
  const { html: xml, cut } = await getHtml(url);
  if (!/<(rss|feed|rdf:RDF)\b/i.test(xml)) throw new Error(NOT_A_LIST);
  return { entries: [...elements(xml, name)].map((e) => e.inner), cut };
}
/** What a tag in a feed entry holds, or ''. */
function xmlText(entry: string, name: string): string {
  for (const e of elements(entry, name, (_, attrs) => !attrs.endsWith('/'))) return decodeEntities(e.inner.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')).trim();
  return '';
}

export const PLATFORMS: Record<string, Platform> = {
  greenhouse: {
    label: 'Greenhouse',
    patterns: [
      /boards-api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9_-]+)/g,
      /(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([A-Za-z0-9_-]+)/g,
      /(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/([A-Za-z0-9_-]+)/g,
    ],
    async fetchJobs(token) {
      const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`) as { jobs?: GreenhouseJob[] };
      return listOf<GreenhouseJob>(data?.jobs).map((j) => ({
        externalId: idStr(j.id),
        title: j.title,
        url: j.absolute_url,
        location: j.location?.name ?? '',
        departments: uniq((j.departments ?? []).map((d) => d.name)),
        workplace: workplaceFrom(j.location?.name),
        description: htmlToText(decodeEntities(j.content ?? '')),
        postedAt: isoOrNull(j.first_published ?? j.updated_at),
        raw: { ...j, content: undefined },
      }));
    },
  },

  lever: {
    label: 'Lever',
    patterns: [
      /api(?:\.eu)?\.lever\.co\/v0\/postings\/([A-Za-z0-9_.-]+)/g,
      /jobs(?:\.eu)?\.lever\.co\/([A-Za-z0-9_.-]+)/g,
    ],
    async fetchJobs(token) {
      let data: LeverJob[];
      try {
        data = await getJson(`https://api.lever.co/v0/postings/${token}?mode=json`);
      } catch (err) {
        if ((err as StatusError).status !== 404) throw err;
        data = await getJson(`https://api.eu.lever.co/v0/postings/${token}?mode=json`);
      }
      return listOf<LeverJob>(data).map((j) => {
        const lists = (j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content ?? '')}`).join('\n\n');
        const c = j.categories ?? {};
        return {
          externalId: idStr(j.id),
          title: j.text,
          url: j.hostedUrl,
          location: uniq([c.location, ...(c.allLocations ?? [])]).join(' / '),
          departments: uniq([c.department, c.team]),
          workplace: workplaceFrom(j.workplaceType) ?? workplaceFrom(c.location),
          description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n'),
          postedAt: isoOrNull(j.createdAt),
          raw: { id: j.id, categories: c, country: j.country, workplaceType: j.workplaceType },
        };
      });
    },
  },

  ashby: {
    label: 'Ashby',
    patterns: [
      /api\.ashbyhq\.com\/posting-api\/job-board\/([A-Za-z0-9_.%-]+)/g,
      /jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/g,
    ],
    async fetchJobs(token) {
      const data = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}?includeCompensation=true`) as { jobs?: AshbyJob[] };
      return listOf<AshbyJob>(data?.jobs)
        .filter((j) => j.isListed !== false)
        .map((j) => ({
          externalId: idStr(j.id),
          title: j.title,
          url: j.jobUrl,
          location: uniq([j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)]).join(' / '),
          departments: uniq([j.department, j.team]),
          workplace: workplaceFrom(j.workplaceType) ?? (j.isRemote ? 'remote' : null),
          description: j.descriptionPlain || htmlToText(j.descriptionHtml ?? ''),
          postedAt: isoOrNull(j.publishedAt),
          raw: {
            id: j.id, location: j.location, secondaryLocations: j.secondaryLocations, isRemote: j.isRemote,
            workplaceType: j.workplaceType, address: j.address, employmentType: j.employmentType,
            compensation: j.compensation?.compensationTierSummary ?? null,
          },
        }));
    },
  },

  workable: {
    label: 'Workable',
    patterns: [
      /apply\.workable\.com\/api\/v1\/widget\/accounts\/([A-Za-z0-9_-]+)/g,
      /apply\.workable\.com\/([A-Za-z0-9_-]+)/g,
      /\/\/([A-Za-z0-9-]+)\.workable\.com/g,
    ],
    async fetchJobs(token) {
      const data = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${token}?details=true`) as { jobs?: WorkableJob[] };
      return listOf<WorkableJob>(data?.jobs).map((j) => {
        const locs = (j.locations ?? []).filter((l) => !l.hidden).map((l) => [l.city, l.region, l.country].filter(Boolean).join(', '));
        return {
          externalId: idStr(j.shortcode ?? j.code ?? j.id),
          title: j.title,
          url: j.url || j.shortlink || j.application_url,
          location: uniq(locs.length ? locs : [[j.city, j.state, j.country].filter(Boolean).join(', ')]).join(' / '),
          departments: uniq([j.department, j.function]),
          workplace: j.telecommuting ? 'remote' : workplaceFrom(j.workplace),
          description: htmlToText(j.description ?? ''),
          postedAt: isoOrNull(j.published_on ?? j.created_at),
          raw: { shortcode: j.shortcode, telecommuting: j.telecommuting, locations: j.locations, employment_type: j.employment_type },
        };
      });
    },
  },

  recruitee: {
    label: 'Recruitee',
    patterns: [/\/\/([A-Za-z0-9-]+)\.recruitee\.com/g],
    async fetchJobs(token) {
      const data = await getJson(`https://${token}.recruitee.com/api/offers/`) as { offers?: RecruiteeJob[] };
      return listOf<RecruiteeJob>(data?.offers)
        .filter((j) => !j.status || j.status === 'published')
        .map((j) => ({
          externalId: idStr(j.id),
          title: j.title,
          url: j.careers_url,
          location: uniq([j.location, ...(j.locations ?? []).map((l) => l.name)]).join(' / '),
          departments: uniq([j.department]),
          workplace: j.remote ? 'remote' : (j.hybrid ? 'hybrid' : (j.on_site ? 'onsite' : workplaceFrom(j.location))),
          description: htmlToText(`${j.description ?? ''}\n${j.requirements ?? ''}`),
          postedAt: isoOrNull(j.published_at ?? j.created_at),
          raw: { id: j.id, remote: j.remote, hybrid: j.hybrid, on_site: j.on_site, locations: j.locations, country_code: j.country_code },
        }));
    },
  },

  smartrecruiters: {
    label: 'SmartRecruiters',
    patterns: [
      /api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9_-]+)/g,
      /(?:careers|jobs)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/g,
    ],
    async fetchJobs(token) {
      const out: AdapterJobs = [];
      for (let offset = 0; offset < 2000; offset += 100) {
        const data = await getJson(`https://api.smartrecruiters.com/v1/companies/${token}/postings?limit=100&offset=${offset}`) as { content?: SmartRecruitersJob[]; totalFound?: number };
        const page = listOf<SmartRecruitersJob>(data?.content);
        for (const j of page) {
          const l = j.location ?? {};
          out.push({
            externalId: idStr(j.id),
            title: j.name,
            url: `https://jobs.smartrecruiters.com/${token}/${j.id}`,
            location: l.fullLocation || [l.city, l.region, l.country].filter(Boolean).join(', '),
            departments: uniq([j.department?.label, j.function?.label]),
            workplace: l.remote ? 'remote' : (l.hybrid ? 'hybrid' : null),
            description: '', // list endpoint has no body; Claude labels from title + location
            postedAt: isoOrNull(j.releasedDate),
            raw: { id: j.id, location: l, typeOfEmployment: j.typeOfEmployment?.label },
          });
        }
        if (offset === 0) out.total = data.totalFound ?? 0;
        if (!page.length || out.length >= (data.totalFound ?? 0)) break;
      }
      return out;
    },
  },

  breezy: {
    label: 'Breezy HR',
    patterns: [/\/\/([A-Za-z0-9-]+)\.breezy\.hr/g],
    async fetchJobs(token) {
      const data = await getJson(`https://${token}.breezy.hr/json`) as BreezyJob[];
      return listOf<BreezyJob>(data).map((j) => ({
        externalId: idStr(j.id ?? j.friendly_id),
        title: j.name,
        url: j.url,
        location: j.location?.name ?? [j.location?.city, j.location?.country?.name].filter(Boolean).join(', '),
        departments: uniq([j.department]),
        workplace: j.location?.is_remote ? 'remote' : null,
        description: '',
        postedAt: isoOrNull(j.published_date),
        raw: { id: j.id, location: j.location, type: j.type?.name },
      }));
    },
  },

  teamtailor: {
    label: 'Teamtailor',
    // Token is a teamtailor.com subdomain, or a full custom host (careers.civo.com) for
    // career sites that run on Teamtailor under the company's own domain.
    patterns: [/\/\/([A-Za-z0-9-]+)\.teamtailor\.com/g],
    async fetchJobs(token) {
      const host = token.includes('.') ? token : `${token}.teamtailor.com`;
      const { entries, cut } = await feedEntries(`https://${host}/jobs.rss`, 'item'), tag = xmlText;
      const out: AdapterJobs = entries.map((it) => {
        const locs = [...elements(it, 'tt:name')].map((e) => decodeEntities(e.inner).trim());
        return {
          externalId: tag(it, 'guid') || tag(it, 'link'),
          title: tag(it, 'title'),
          url: tag(it, 'link'),
          location: uniq(locs).join(' / '),
          departments: uniq([tag(it, 'tt:department')]),
          workplace: workplaceFrom(tag(it, 'remoteStatus')),
          description: htmlToText(tag(it, 'description')),
          postedAt: isoOrNull(tag(it, 'pubDate')),
          raw: { remoteStatus: tag(it, 'remoteStatus'), locations: locs },
        };
      });
      out.truncated = cut || out.length === TEAMTAILOR_PAGE;
      return out;
    },
  },
  workday: {
    label: 'Workday',
    // Token: "<tenant>.wd<N>/<site>", e.g. "salesforce.wd12/Slack".
    patterns: [/(?<![A-Za-z0-9-])([A-Za-z0-9-]+\.wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/g],
    async fetchJobs(token, { preview = false, post = postJson, pause = 250 } = {}) {
      const [host, site] = token.split('/');
      const hostPart = String(host), tenant = hostPart.split('.')[0];
      const base = `https://${hostPart}.myworkdayjobs.com`;
      const out: AdapterJobs = [];
      let total = Infinity;
      let read = 0; // rows seen, the unusable ones too, so that one of those does not look like a cut
      // Big employers list thousands of roles; 100 pages (2,000 jobs) is the cap per night.
      // Workday itself never reports a total above 2,000, so reaching it means "or more" (#238).
      for (let offset = 0; offset < WORKDAY_CAP; offset += 20) {
        const data = await post(`${base}/wday/cxs/${tenant}/${site}/jobs`, { limit: 20, offset, searchText: '', appliedFacets: {} }) as { jobPostings?: WorkdayJob[]; total?: number };
        const page = listOf<WorkdayJob>(data?.jobPostings);
        read += page.length;
        for (const j of page) {
          if (!j.externalPath) continue;
          out.push({
            externalId: j.externalPath,
            title: j.title,
            url: `${base}/${site}${j.externalPath}`,
            location: j.locationsText ?? '',
            departments: [],
            // Workday says remote or hybrid in remoteType; a role with neither, at a named place,
            // is an office role (#177). "3 Locations" names none, and one of them may be remote: not known (#456).
            workplace: workplaceFrom(j.remoteType) ?? workplaceFrom(j.locationsText) ?? (j.locationsText && !/^\s*(\d+|multiple|various)\s+locations?\s*$/i.test(j.locationsText) ? 'onsite' : null),
            description: '', // list endpoint has no body
            postedAt: null,  // only relative text ("Posted 2 Days Ago"); first_seen is used instead
            raw: { externalPath: j.externalPath, bulletFields: j.bulletFields ?? null, postedOn: j.postedOn, remoteType: j.remoteType ?? null },
          });
        }
        if (offset === 0) total = data.total ?? Infinity; // later pages report total 0
        if (preview) { out.total = Number.isFinite(total) ? total : out.length; break; }
        if (page.length < 20 || read >= total) break;
        await new Promise((r) => setTimeout(r, pause)); // Workday rate-limits fast paging (HTTP 503)
      }
      if (read && !out.length) throw new Error(NOT_A_LIST); // as fetchJobs does for the others: here such rows are left out before it sees them (#550)
      if (!preview) {
        out.total = Number.isFinite(total) ? total : out.length;
        out.truncated = read >= WORKDAY_CAP || out.total > read;
      }
      return out;
    },
  },

  rippling: {
    label: 'Rippling',
    patterns: [
      /api\.rippling\.com\/platform\/api\/ats\/v1\/board\/([A-Za-z0-9_-]+)/g,
      /ats\.rippling\.com\/([A-Za-z0-9_-]+)/g,
    ],
    async fetchJobs(token) {
      const data = await getJson(`https://api.rippling.com/platform/api/ats/v1/board/${token}/jobs`) as RipplingJob[];
      // The feed repeats a job once per location; merge them.
      const byId = new Map<Id | undefined, { j: RipplingJob; locs: string[] }>();
      for (const j of listOf<RipplingJob>(data)) {
        const prev = byId.get(j.uuid);
        const loc = j.workLocation?.label;
        if (prev) { if (loc && !prev.locs.includes(loc)) prev.locs.push(loc); continue; }
        byId.set(j.uuid, { j, locs: loc ? [loc] : [] });
      }
      return [...byId.values()].map(({ j, locs }) => ({
        externalId: idStr(j.uuid),
        title: j.name,
        url: j.url,
        location: locs.join(' / '),
        departments: uniq([j.department?.label]),
        workplace: workplaceFrom(locs.join(' ')),
        description: '',
        postedAt: null,
        raw: { uuid: j.uuid, locations: locs },
      }));
    },
  },

  bamboohr: {
    label: 'BambooHR',
    patterns: [/(?<![A-Za-z0-9-])([A-Za-z0-9-]+)\.bamboohr\.com/g],
    async fetchJobs(token) {
      const data = await getJson(`https://${token}.bamboohr.com/careers/list`) as { result?: BambooJob[] };
      return listOf<BambooJob>(data?.result).map((j) => {
        const l: BambooPlace = j.atsLocation ?? j.location ?? {};
        const location = [l.city, l.state ?? l.province, l.country].filter(Boolean).join(', ');
        return {
          externalId: idStr(j.id),
          title: j.jobOpeningName,
          url: `https://${token}.bamboohr.com/careers/${j.id}`,
          location,
          departments: uniq([j.departmentLabel]),
          // locationType's codes are undocumented, so only the explicit flag is trusted.
          workplace: j.isRemote === true ? 'remote' : null,
          description: '',
          postedAt: null,
          raw: { id: j.id, location: j.location, atsLocation: j.atsLocation, isRemote: j.isRemote, locationType: j.locationType, employment: j.employmentStatusLabel },
        };
      });
    },
  },

  pinpoint: {
    label: 'Pinpoint',
    patterns: [/\/\/([A-Za-z0-9-]+)\.pinpointhq\.com/g],
    async fetchJobs(token) {
      const data = await getJson(`https://${token}.pinpointhq.com/postings.json`) as { data?: PinpointJob[] };
      return listOf<PinpointJob>(data?.data).map((j) => ({
        externalId: idStr(j.id),
        title: j.title,
        url: j.url,
        location: [j.location?.city ?? j.location?.name, j.location?.province, j.location?.country].filter(Boolean).join(', '),
        departments: uniq([j.job?.department?.name, j.job?.division?.name]),
        workplace: workplaceFrom(j.workplace_type),
        description: htmlToText([j.description, j.key_responsibilities, j.skills_knowledge_expertise, j.benefits].filter(Boolean).join('\n')),
        postedAt: null,
        raw: { id: j.id, location: j.location, workplace_type: j.workplace_type, compensation: j.compensation_visible ? j.compensation : null, employment_type: j.employment_type },
      }));
    },
  },

  gem: {
    label: 'Gem',
    patterns: [
      /api\.gem\.com\/job_board\/v0\/([A-Za-z0-9_-]+)/g,
      /jobs\.gem\.com\/([A-Za-z0-9_-]+)/g,
    ],
    async fetchJobs(token) {
      const data = await getJson(`https://api.gem.com/job_board/v0/${token}/job_posts/`) as GemJob[];
      return listOf<GemJob>(data).map((j) => ({
        externalId: idStr(j.id ?? j.absolute_url),
        title: j.title,
        url: j.absolute_url,
        location: j.location?.name ?? '',
        departments: uniq((j.departments ?? []).map((d) => d.name)),
        workplace: workplaceFrom(j.location_type ?? j.location?.name),
        description: htmlToText(decodeEntities(j.content ?? '')),
        postedAt: isoOrNull(j.first_published_at ?? j.created_at ?? j.updated_at),
        raw: { id: j.id, location: j.location, location_type: j.location_type ?? null },
      }));
    },
  },

  homerun: {
    label: 'Homerun',
    patterns: [/feed\.homerun\.co\/([A-Za-z0-9-]+)/g],
    async fetchJobs(token) {
      const { entries, cut } = await feedEntries(`https://feed.homerun.co/${token}`, 'entry'), tag = xmlText;
      const out: AdapterJobs = entries.map((it) => ({
        externalId: tag(it, 'id'),
        title: tag(it, 'title'),
        url: (it.match(/<link[^>]*href="([^"]+)"/) ?? [])[1] ?? tag(it, 'id'),
        location: '',
        departments: [],
        workplace: null,
        description: htmlToText(tag(it, 'content') || tag(it, 'summary')),
        postedAt: isoOrNull(tag(it, 'published') || tag(it, 'updated')),
        raw: {},
      }));
      out.truncated = cut;
      return out;
    },
  },
};

/** A board as read: how many jobs it has, and whether some were left out, are always known. */
export type ReadJobs = BoardJobs & { total: number; truncated: boolean };

/** Finds every (platform, token) pair referenced in a URL or a block of HTML. */
export function findBoards(text: string | null | undefined): BoardRef[] {
  const found = new Map<string, BoardRef>();
  if (!text) return [];
  // Pages embed links inside JSON, so slashes arrive as \/ or \u002F.
  text = text.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  for (const [platform, def] of Object.entries(PLATFORMS)) {
    for (const re of def.patterns) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) {
        let token: string;
        try { token = decodeURIComponent(m.slice(1).filter(Boolean).join('/')).replace(/[.]+$/, ''); } catch { continue; }
        if (!token || NOT_A_TOKEN.has(token.toLowerCase())) continue;
        // An encoded slash, ? or # in a link must not send the read to another address on the platform (#310).
        // Workday's token is two parts; the slash between them is ours.
        if (/[?#\\\u0000-\u001f]|\.\./.test(token) || token.split('/').length !== m.slice(1).filter(Boolean).length) continue;
        // Case varies between links to the same board; tokens are case-insensitive on every platform here.
        const key = `${platform}:${token.toLowerCase()}`;
        if (!found.has(key)) found.set(key, { platform, token });
      }
    }
  }
  return [...found.values()];
}

/** An address a visitor can open, as the board gave it. Anything else a feed may hold (`javascript:`, `data:`, half an address) is left out: the role stays, without a link (#577). */
const webAddress = (url: unknown): string | null => {
  const s = typeof url === 'string' ? url.trim() : '';
  return /^https?:\/\//i.test(s) && URL.canParse(s) ? s : null;
};

/**
 * Reads a board. With { preview: true }, platforms that page (Workday) read only the first
 * page and report the board's full count as `.total`; others ignore it.
 */
export async function fetchJobs(platform: string, token: string, opts: ReadOptions = {}): Promise<ReadJobs> {
  const def = PLATFORMS[platform];
  if (!def) throw new Error(`Unknown platform ${platform}`);
  const jobs = await def.fetchJobs(token, opts);
  const valid = jobs.filter((j) => j.externalId && j.title) as ReadJobs;
  // Rows, but not one that is a job: this is not the list it used to be either (#457).
  if (jobs.length && !valid.length) throw new Error(NOT_A_LIST);
  for (const j of valid) { j.location = cleanLocation(j.location); j.url = webAddress(j.url); }
  valid.total = jobs.total ?? valid.length;
  // True when the platform listed more jobs than were read (Workday and SmartRecruiters stop at
  // 2,000, Teamtailor at 100) or the feed was longer than is read.
  // A truncated list must not be used to close postings.
  valid.truncated = jobs.truncated ?? (jobs.total ?? jobs.length) > jobs.length;
  return valid;
}
