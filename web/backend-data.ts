// What /backend draws: where a request goes, by route, function and table, in the same form as
// wiring-data.ts. scanner/test/wiring.test.ts checks it against the code: every file, every route and
// every table named here exists, and every table in the migrations is on the map.

import type { Lane, Part, Path, Wire } from './wiring-map.ts';

export const LANES: Lane[] = [
  { id: 'page', title: 'Your browser' },
  { id: 'node', title: 'Node.js server' },
  { id: 'pg', title: 'PostgreSQL' },
  { id: 'outside', title: 'Outside services' },
  { id: 'care', title: 'On a timer, on the server' },
];

// `rows` are what is inside a part: [title, [[name, words], …]]. Titles used: Routes, Tables, Stores.
export const PARTS: Part[] = [
  { id: 'app', lane: 'page', name: 'The page', line: 'Matrix, filters, search', what: 'Gets the whole list once, then filters and sorts it here. A search you type is never sent.', files: ['web/boot.ts', 'web/data.ts', 'web/companies.ts', 'web/newjobs.ts'] },
  { id: 'keybox', lane: 'page', name: 'The key box', line: 'Where you paste an AI key', state: 'you', what: 'Encrypts the key in the page before saving it. There is no Borderless route that takes an AI key.', files: ['web/ai-settings.ts', 'web/vault.ts'] },
  { id: 'idb', lane: 'page', name: 'IndexedDB', line: 'On your device, not in a cloud', what: 'The browser’s own database, a file on your computer. The key in it is encrypted with a second key (AES-GCM, 256 bit) that the browser made and will not show to any code. Choose “This tab only” and the AI key goes in session storage, which is gone when the tab closes.', rows: ['Stores', [['kv', 'Settings, encrypted keys, profile, applications, research results'], ['labels, fits, pages', 'Answers you already paid an AI for']]], files: ['web/store.ts', 'web/vault.ts'] },
  { id: 'run', lane: 'page', name: 'Job board search', line: 'More job boards, in Research', state: 'you', what: 'Runs the whole search from the browser: takes a ticket, asks Claude, checks every answer, drops doubles, saves the results. The server never sees a result.', files: ['web/research/research.ts', 'web/research/compat.ts'] },
  { id: 'local', lane: 'page', name: 'Visitor’s own counter', line: 'Stands in for the server', state: 'you', what: 'Without a sign-in, the search’s calls to /api/research are answered here, inside the page. Your switches, limits and run counts stay in IndexedDB.', files: ['web/research/local.ts'] },
  { id: 'check', lane: 'page', name: 'Worldwide check', line: 'Reads postings with AI', state: 'you', what: 'Asks the AI service whether an open role can really be done from anywhere. Answers already on the server are used first, so you do not pay for them.', files: ['web/run.ts', 'web/claude.ts'] },
  { id: 'panel', lane: 'page', name: 'Admin', line: 'Review, correct, rescan', state: 'owner', what: 'The owner’s screen. What it changes goes to an /api/admin route, and the server checks the session each time.', files: ['web/sign-in.ts', 'web/admin.ts'] },

  { id: 'public', lane: 'node', name: 'Public routes', line: 'Read only, no sign-in', what: 'Answers with job data. Nothing here writes to the database. The big lists are built once after each scan, kept in memory and sent compressed, and a company’s page is kept for a minute. Whether something changed is asked of the database every 2 seconds at most, for all visitors together. A browser that already has the latest gets a 304 and nothing else. Reading single companies and roles is limited to 600 a minute for each address, counted in memory and not saved. What the application form of a role asks is read from its hiring system’s public page when first asked for, kept in memory for six hours, and limited like the other costly reads: four are read at a time, twenty more wait, and one above that is told to come back.', rows: ['Routes', [['GET /api/pulse', 'The matrix: every company and its counts'], ['GET /api/companies/:id', 'One company, when you open it'], ['GET /api/postings', 'Posting texts, for the AI checks'], ['GET /api/postings/new', 'What opened since your last visit'], ['GET /api/postings/:id/form', 'What the application form of a role asks, for Quick apply'], ['GET /api/postings/untracked', 'Every role whose board is not read any more: the same list for everyone'], ['GET /api/demand', 'Which skills open roles name, by kind of role'], ['GET /api/labels', 'Worldwide answers already found'], ['GET /api/news', 'The latest articles, for a break'], ['GET /health', 'Did the last scan work?'], ['GET /ready', 'May visitors be sent here? Asked every second while a deploy replaces the app']]], files: ['scanner/src/server.ts', 'scanner/src/api.ts', 'scanner/src/answers.ts', 'scanner/src/ats/forms.ts', 'scanner/src/turns.ts'] },
  { id: 'mcp', lane: 'node', name: 'MCP route', line: 'For AI apps', what: 'The same public data as tools for Claude Desktop, Cursor and others. 60 requests a minute for each address, counted in memory and not saved. How often each tool is called, how it ended and how long it took is saved as hourly totals. Three questions that need the database are answered at once; the others wait their turn.', rows: ['Routes', [['POST /mcp', 'JSON-RPC, read only']]], files: ['scanner/src/mcp-server.ts', 'scanner/src/mcp-counts.ts'], doc: 'docs/MCP.md' },
  { id: 'auth', lane: 'node', name: 'Sign-in check', line: 'Owner only', state: 'owner', what: 'Every admin, research and report request passes here, except the public list of job boards. It looks up the cookie’s hash in sessions; for one address, cookies that are no session at most 60 times a minute. Writes must also come from this site’s own pages.', rows: ['Routes', [['POST /api/auth/request', 'Emails a 12-digit code'], ['POST /api/auth/verify', 'Turns a code into a session cookie'], ['GET /api/auth/me', 'Who is signed in']]], files: ['scanner/src/auth.ts', 'scanner/src/server.ts'] },
  { id: 'research', lane: 'node', name: 'Research routes', line: 'Tickets and counts', state: 'owner', what: 'Says which job boards may be searched and with which tools, and holds the daily limit. It gets numbers back (how many, how long, what it cost), never the jobs.', rows: ['Routes', [['GET /api/research/public', 'What visitors may search: no sign-in'], ['POST /api/research/runs', 'Take a ticket'], ['POST /api/research/runs/:id/start', 'The search begins, the ticket is spent'], ['POST /api/research/runs/:id/finish', 'Counts, tokens and cost'], ['POST /api/research/companies', 'New employers: name and website']]], files: ['scanner/src/research.ts', 'scanner/src/providers.ts'] },
  { id: 'admin', lane: 'node', name: 'Admin and review', line: 'New employers, corrections', state: 'owner', what: 'Keeps new employers in a queue, looks for the job board on each one’s own website, and adds it only when the owner approves.', rows: ['Routes', [['GET /api/admin/review', 'What is waiting'], ['POST /api/admin/candidates/:id/approve', 'Put an employer on the list'], ['POST /api/admin/companies', 'Add a company by hand'], ['POST /api/admin/labels', 'Save worldwide answers'], ['POST /api/admin/rescan', 'Scan now']]], files: ['scanner/src/admin.ts', 'scanner/src/review.ts'] },
  { id: 'reports', lane: 'node', name: 'Report routes', line: 'Wrong listing, or an idea', state: 'owner', what: 'Files a GitHub issue with the server’s own token, so only someone signed in may use it. The same listing reported twice for the same reason gives one issue, and one whose answer got lost is looked for on GitHub before it is filed again.', rows: ['Routes', [['POST /api/reports', 'A listing that is wrong'], ['POST /api/issues', 'A problem or an idea, with pictures']]], files: ['scanner/src/reports.ts'] },

  { id: 't-jobs', lane: 'pg', name: 'Jobs', line: 'postings, posting_events', what: 'The heart of it. Only the scan writes jobs, and only from a company’s own board.', rows: ['Tables', [['postings', 'One row for each job, with its text, and the facts and skills read from it'], ['posting_events', 'Opened, changed, closed, came back']]], files: ['scanner/src/scan.ts'] },
  { id: 't-companies', lane: 'pg', name: 'Companies', line: 'companies, boards, corrections', what: 'Which companies are followed and where each one posts. The owner’s corrections sit in their own table, so a sync never loses them.', rows: ['Tables', [['companies', 'The list you see'], ['boards', 'Each job board, and how its last read went'], ['board_companies', 'Which board belongs to whom'], ['careers_pages', 'For companies without a readable board'], ['company_edits', 'Added, removed or corrected by the owner'], ['catalog_counts', 'How long the list was each day']]], files: ['scanner/src/catalog.ts', 'scanner/src/sync.ts'] },
  { id: 't-history', lane: 'pg', name: 'Scan history', line: 'Runs, snapshots, news', what: 'What each scan did, so a missed or failed read can be told apart from a company that stopped hiring.', rows: ['Tables', [['scan_runs', 'One row for each scan'], ['board_reads', 'One row for each board in a scan; after 30 days, one a day'], ['page_snapshots', 'Careers pages, as they read that day. The current text stays; older ones go after 180 days'], ['company_news', 'Posts and releases from their feeds'], ['job_runs', 'When the backup and the weekly re-check last ended well'], ['mcp_counts', 'The MCP server’s calls as hourly totals, for 90 days']]], files: ['scanner/src/scan.ts', 'scanner/src/retention.ts'] },
  { id: 't-labels', lane: 'pg', name: 'Worldwide answers', line: 'labels', what: 'AI answers from the owner’s browser, and the owner’s own corrections. Tied to the text of the posting: if the text changes, the answer no longer counts.', rows: ['Tables', [['labels', 'Scope, regions, the sentence that proves it']]], files: ['scanner/src/admin.ts'] },
  { id: 't-queue', lane: 'pg', name: 'Review queue', line: 'employer_candidates and more', state: 'owner', what: 'Employers a search found wait here, out of sight, until the owner decides.', rows: ['Tables', [['employer_candidates', 'Name, website, what was found there'], ['review_items', 'Other things to look at, such as a board that broke'], ['admin_log', 'What the owner did and when']]], files: ['scanner/src/review.ts'] },
  { id: 't-runs', lane: 'pg', name: 'Search counts', line: 'research_runs, mcp_providers', state: 'owner', what: 'The owner’s searches as numbers. There is no column for a job that was found, or for a key.', rows: ['Tables', [['mcp_providers', 'Which job boards are on, tools, search terms, daily limit'], ['research_runs', 'State, counts, tokens, cost'], ['feature_flags', 'Who may use what']]], files: ['scanner/src/research.ts'] },
  { id: 't-access', lane: 'pg', name: 'Sign-in', line: 'users, sessions, login_codes', state: 'owner', what: 'One user: the owner. Codes and session tokens are stored as hashes, never as they are.', rows: ['Tables', [['users', 'The owner'], ['sessions', 'Hash of the cookie, and when it ends'], ['login_codes', 'Hash of the code, emails sent, and when it ends']]], files: ['scanner/src/auth.ts'] },
  { id: 't-reports', lane: 'pg', name: 'Reports', line: 'listing_reports, issue_pictures', state: 'owner', what: 'Remembers which listing was already reported, and holds the pictures an issue shows.', rows: ['Tables', [['listing_reports', 'The job, the reason, the issue number'], ['issue_pictures', 'Newest pictures only; old ones are deleted']]], files: ['scanner/src/reports.ts'] },

  { id: 'ai', lane: 'outside', name: 'Anthropic', line: 'Or the AI service you chose', state: 'you', what: 'Called by your browser with your key. Searching job boards needs Claude, because Anthropic connects to the job board itself; the other AI work can use another service or a model on your computer.', files: ['web/claude.ts', 'web/llm/providers.ts'], doc: 'docs/AI-PROVIDERS.md' },
  { id: 'hiringcafe', lane: 'outside', name: 'HiringCafe', line: 'Owner only for now', state: 'owner', what: 'A job search with an MCP server. It asks for no key: the key you enter is the Claude one. Its terms could not be read, so only the owner may search it. JobRadar, Workable Jobs and Dev Global Jobs work the same way.', files: ['scanner/src/providers.ts'] },
  { id: 'open', lane: 'outside', name: 'Himalayas and Jobicy', line: 'Open to everyone', state: 'you', what: 'The two job searches whose terms allow any visitor to use them, with their own Claude key.', files: ['scanner/src/providers.ts'] },
  { id: 'sites', lane: 'outside', name: 'Company sites and boards', line: 'Greenhouse, Lever, Ashby…', what: 'Read by the server, never by your browser. No key: these are the public boards a company points to itself.', files: ['scanner/src/ats/index.ts', 'scanner/src/discover.ts'] },
  { id: 'mail', lane: 'outside', name: 'Resend', line: 'Sends the sign-in code', state: 'owner', what: 'The email service. It is used for the owner’s code and for nothing else.', files: ['scanner/src/auth.ts'] },
  { id: 'github', lane: 'outside', name: 'GitHub', line: 'Issues', state: 'owner', what: 'The owner’s reports become public issues. The server files them with its own token.', files: ['scanner/src/reports.ts'] },

  { id: 'scan', lane: 'care', name: 'Scan', line: 'Every hour, at :05', what: 'Reads every followed board, careers page and feed, and compares it with what is stored. Each board is saved in one transaction: all of it or nothing. A failed or suspiciously empty read closes no jobs.', rows: ['Command', [['cli.js daily', 'Sync, scan, then try waiting employers again']]], files: ['scanner/src/scan.ts', 'scanner/src/cli.ts', 'deploy/systemd/borderless-daily.timer'] },
  { id: 'sync', lane: 'care', name: 'Sync', line: 'Before each scan', what: 'Puts the company lists from the repository and the owner’s corrections together into the tables. Also runs after a deploy and after every correction.', rows: ['Command', [['cli.js sync', 'Lists and corrections into tables']]], files: ['scanner/src/sync.ts', 'scanner/src/catalog.ts'] },
  { id: 'weekly', lane: 'care', name: 'Re-check', line: 'Sundays, 01:15 Manila', what: 'Visits each company’s own site again to see which job board it uses now, writes that to a file on the server, then syncs.', rows: ['Command', [['cli.js weekly', 'Find boards, links and feeds again']]], files: ['scanner/src/discover.ts', 'scanner/src/enrich.ts', 'deploy/systemd/borderless-weekly.timer'] },
  { id: 'backup', lane: 'care', name: 'Backup', line: 'Every night, 04:00 Manila', what: 'A full copy of PostgreSQL in one file. Fourteen days are kept. Nothing from your browser is in it, because it was never on the server. If no good one was made for 26 hours, /health says so.', files: ['deploy/backup.sh', 'deploy/systemd/borderless-backup.timer'] },
];

export const WIRES: Wire[] = [
  ['app', 'public', 'Asks for the list, a company, or what is new'],
  ['public', 't-jobs', 'Reads jobs and their history'],
  ['public', 't-companies', 'Reads the list'],
  ['public', 't-labels', 'Reads the saved answers'],
  ['public', 'sites', 'Reads what the application form of one role asks, when Quick apply asks'],
  ['mcp', 't-jobs', 'Reads jobs'],
  ['mcp', 't-history', 'Adds its totals once a minute'],
  ['auth', 'reports', 'Lets the owner’s report through'],
  ['app', 'auth', 'The owner’s report, with the session cookie'],
  ['reports', 't-reports', 'Notes it, so it is filed once'],
  ['reports', 'github', 'Opens the issue'],

  ['keybox', 'idb', 'Saves the key, encrypted'],
  ['keybox', 'ai', 'One small request, to see that the key works'],
  ['idb', 'run', 'Hands over the key, opened in memory for the search'],
  ['idb', 'check', 'Hands over the key and earlier answers'],

  ['run', 'local', 'A visitor’s ticket, asked and answered in the page'],
  ['local', 'research', 'One question only: what may visitors search?'],
  ['run', 'auth', 'The owner’s ticket request, with the session cookie'],
  ['auth', 'research', 'Lets the owner through'],
  ['research', 't-runs', 'Checks the daily limit, writes the counts'],
  ['run', 'ai', 'The search, with your key and the job board’s address'],
  ['ai', 'hiringcafe', 'Calls its search tool'],
  ['ai', 'open', 'Calls their search tools'],
  ['run', 'idb', 'Saves the jobs it found'],
  ['research', 'admin', 'New employers: name and website only'],
  ['admin', 't-queue', 'Puts them in the queue'],

  ['check', 'public', 'Gets posting texts and saved answers'],
  ['check', 'ai', 'The posting’s text, with your key'],
  ['check', 'auth', 'The owner’s new answers, to be shared'],
  ['auth', 'admin', 'Lets the owner through'],
  ['admin', 't-labels', 'Saves the answers'],

  ['panel', 'auth', 'Code, session cookie, and every button'],
  ['auth', 't-access', 'Checks the code or the session'],
  ['auth', 'mail', 'The code to send'],
  ['admin', 'sites', 'Looks for a new employer’s job board'],
  ['admin', 't-companies', 'Writes an approved company or a correction'],

  ['scan', 'sites', 'Reads every board, page and feed'],
  ['scan', 't-jobs', 'Writes new, changed and closed jobs'],
  ['scan', 't-history', 'Writes how each read went'],
  ['sync', 't-companies', 'Writes the list the scan follows'],
  ['weekly', 'sites', 'Finds which board each company uses now'],
  ['weekly', 'sync', 'Passes on what changed'],
  ['backup', 't-history', 'Copies this table, and all the others'],
];

// Each step: from, to, what happens, and the call or statement behind it.
export const PATHS: Path[] = [
  { id: 'key', name: 'You enter an AI key', note: 'Two hops, and neither is the Borderless server.', steps: [
    ['keybox', 'idb', 'The page encrypts the key and saves it on your device.', 'vault.seal() → IndexedDB kv.settings'],
    ['keybox', 'ai', 'The page asks the AI service one small thing, to see that the key works.', 'GET api.anthropic.com/v1/models?limit=1']] },
  { id: 'hiringcafe', name: 'The owner searches HiringCafe', note: 'The jobs go to the browser. What reaches PostgreSQL is a count, and the names of new employers.', steps: [
    ['idb', 'run', 'The Claude key is opened in memory. HiringCafe itself needs no key.', 'vault.unseal()'],
    ['run', 'auth', 'The browser asks the server for a ticket.', 'POST /api/research/runs'],
    ['auth', 'research', 'The session is good, and the owner may search this board.', 'auth.session() → gate()'],
    ['research', 't-runs', 'Still under today’s limit? One row is reserved.', 'INSERT INTO research_runs'],
    ['run', 'ai', 'The browser sends the search to Claude, with the ticket’s address and tools.', 'beta.messages.create({ mcp_servers: [hiringcafe.com/api/mcp] })'],
    ['ai', 'hiringcafe', 'Anthropic’s servers call HiringCafe. Borderless is not in between.', 'search_jobs, get_job_details'],
    ['run', 'idb', 'The answers are checked against your settings, doubles dropped, the rest saved here.', 'classify() → combine() → IndexedDB kv.newJobsRecent'],
    ['research', 'admin', 'Employers the list does not have yet: name and website, never the job. A switch turns this off.', 'POST /api/research/companies'],
    ['admin', 't-queue', 'They wait for the owner. The next path shows what happens then.', 'INSERT INTO employer_candidates']] },
  { id: 'found', name: 'How a found employer’s jobs get saved', note: 'This is the only way a search ends in new jobs for everyone.', steps: [
    ['admin', 'sites', 'The server looks for a job board on the employer’s own website.', 'discover()'],
    ['panel', 'auth', 'The owner sees what was found and approves it.', 'POST /api/admin/candidates/:id/approve'],
    ['admin', 't-companies', 'The employer joins the list.', 'INSERT INTO company_edits → sync()'],
    ['scan', 'sites', 'Its own board is read at once, and every hour after that.', 'fetchJobs()'],
    ['scan', 't-jobs', 'Its jobs are saved, from its board and not from HiringCafe.', 'INSERT INTO postings, posting_events'],
    ['public', 't-jobs', 'Everyone’s next visit shows them.', 'GET /api/pulse']] },
  { id: 'visitor', name: 'You search more job boards', note: 'Nothing about your search is sent to Borderless.', steps: [
    ['local', 'research', 'The page asks which boards visitors may search. The same answer for everyone.', 'GET /api/research/public'],
    ['run', 'local', 'The ticket and the daily limit are handled inside the page.', 'localApi()'],
    ['idb', 'run', 'Your Claude key is opened in memory.', 'vault.unseal()'],
    ['run', 'ai', 'Your browser asks Claude, with your key.', 'beta.messages.create({ mcp_servers: […] })'],
    ['ai', 'open', 'Anthropic calls Himalayas or Jobicy.', 'search_jobs'],
    ['run', 'idb', 'The jobs are saved on your device.', 'IndexedDB kv.newJobsRecent']] },
  { id: 'scan', name: 'The hourly scan', note: 'This is where jobs come from. No AI and no keys.', steps: [
    ['sync', 't-companies', 'The company lists and the owner’s corrections go into the tables.', 'cli.js daily → syncAll()'],
    ['scan', 'sites', 'Every active board is read.', 'fetchJobs(platform, token)'],
    ['scan', 't-jobs', 'Compared with what is stored: opened, changed, closed, came back.', 'applyBoardScan(), one transaction for each board'],
    ['scan', 't-history', 'How each read went is written down.', 'INSERT INTO board_reads, scan_runs']] },
  { id: 'open', name: 'You open the site', note: 'One request fills the whole matrix.', steps: [
    ['app', 'public', 'The page asks for the list.', 'GET /api/pulse'],
    ['public', 't-companies', 'After a new scan the answer is built again. Otherwise it is already in memory.', 'pulseCache()'],
    ['public', 't-jobs', 'Open jobs are counted, and each month’s opened and closed.', 'SELECT … FROM postings, posting_events']] },
  { id: 'labels', name: 'A worldwide check', note: 'A visitor’s answers stay on their device. The owner’s are shared with everyone.', steps: [
    ['check', 'public', 'Saved answers first, then the texts still to be read.', 'GET /api/labels, GET /api/postings?ids='],
    ['check', 'ai', 'The AI service reads those texts, with your key.', 'messages.create()'],
    ['check', 'auth', 'Owner only: the new answers go to the server.', 'POST /api/admin/labels'],
    ['auth', 'admin', 'The session is checked.', 'auth.session()'],
    ['admin', 't-labels', 'Saved, if the posting’s text is still the same.', 'INSERT INTO labels']] },
  { id: 'signin', name: 'The owner signs in', note: 'Nobody else has an account.', steps: [
    ['panel', 'auth', 'An email address, then the code.', 'POST /api/auth/request, /api/auth/verify'],
    ['auth', 't-access', 'Only a hash of the code is saved. A good code makes a session, also as a hash.', 'INSERT INTO login_codes, sessions'],
    ['auth', 'mail', 'The code goes out by email, only to the owner’s address.', 'POST api.resend.com/emails']] },
  { id: 'report', name: 'The owner reports a listing', note: 'Behind the sign-in, because the issue is filed with the server’s token.', steps: [
    ['app', 'auth', 'The job, a reason, and a note.', 'POST /api/reports'],
    ['auth', 'reports', 'The session is good, and it is the owner.', 'auth.session()'],
    ['reports', 't-reports', 'Claimed first, so pressing it twice makes one issue.', 'INSERT INTO listing_reports'],
    ['reports', 'github', 'The server opens the issue and sends you the link.', 'POST api.github.com/repos/…/issues']] },
];
