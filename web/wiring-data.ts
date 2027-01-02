// What /wiring draws (#297): the parts of Borderless, what flows between them, and paths to follow.
// scanner/test/wiring.test.ts checks that every file named here exists, so the map cannot name a part
// that is gone. Add a part here when one is added to the code.

import type { Lane, Part, Path, Wire } from './wiring-map.ts';

export const LANES: Lane[] = [
  { id: 'sources', title: 'Where jobs come from' },
  { id: 'server', title: 'Borderless server' },
  { id: 'browser', title: 'Your browser' },
  { id: 'ai', title: 'Only when you ask' },
  { id: 'ways', title: 'Other ways in' },
  { id: 'care', title: 'Keeping it right' },
];

// state: live (default) · you (needs your own key) · owner (only the site owner) · off (built, switched off) · planned
export const PARTS: Part[] = [
  { id: 'boards', lane: 'sources', name: 'Company job boards', line: 'Greenhouse, Lever, Ashby…', what: 'Each company’s own public job board. About 20 systems can be read, always from the company’s own board and not from a site that copies it.', files: ['scanner/src/ats/index.ts'] },
  { id: 'careers', lane: 'sources', name: 'Careers pages', line: 'When there is no board', what: 'Companies without a readable board get their careers page read: the roles listed on it, or the line that says there are none.', files: ['scanner/src/pageroles.ts'] },
  { id: 'feeds', lane: 'sources', name: 'Blogs and news feeds', line: 'What happened lately', what: 'The company’s own blog, news and release feeds. They fill the news part of the company panel.', files: ['scanner/src/intel.ts'] },
  { id: 'wikidata', lane: 'sources', name: 'Wikidata', line: 'Where a company is based', what: 'Headquarters for the small globe, matched by the company’s website. Companies that are not in it show as not known.', files: ['scanner/src/enrich.ts'] },

  { id: 'recheck', lane: 'server', name: 'Weekly re-check', line: 'Which board does each use?', what: 'Looks again at which job board each company uses, and leaves out companies that turn out to be hybrid or have nothing to follow. It starts from the lists in the repository.', files: ['scanner/src/discover.ts', 'scanner/src/curate.ts', 'scanner/src/enrich.ts'] },
  { id: 'scanner', lane: 'server', name: 'Hourly scanner', line: 'No AI, no keys', what: 'Reads every board, careers page and feed each hour and notes what opened, changed, closed or came back. A failed read changes nothing.', files: ['scanner/src/scan.ts', 'scanner/src/http.ts'] },
  { id: 'db', lane: 'server', name: 'PostgreSQL', line: 'Postings, events, snapshots', what: 'Public job data only. There is no table for visitors, because nothing about them is kept.', files: ['scanner/src/db.ts', 'scanner/src/catalog.ts'], libs: [['pg', 'The server’s one runtime dependency']] },
  { id: 'api', lane: 'server', name: 'Public API', line: 'Read-only JSON, cached', what: 'Serves the site and the data behind it. No sign-in and no cookies for visitors. It also files the owner’s reports on GitHub.', files: ['scanner/src/server.ts', 'scanner/src/api.ts', 'scanner/src/reports.ts'] },
  { id: 'mcp', lane: 'server', name: 'MCP server', line: '/mcp, for AI apps', what: 'The same public data as read-only tools for AI apps: search roles, look up a company, see its hiring history. No key, nothing to sign up for.', files: ['scanner/src/mcp-server.ts', 'web/query.ts'], doc: 'docs/MCP.md' },
  { id: 'admin', lane: 'server', name: 'Admin and sign-in', line: 'The owner only', state: 'owner', what: 'The owner signs in with an emailed code to review new companies, correct the lists and run extra research. Nobody else has an account.', files: ['web/sign-in.ts', 'scanner/src/auth.ts', 'scanner/src/admin.ts', 'scanner/src/research.ts'] },

  { id: 'app', lane: 'browser', name: 'The app', line: 'Matrix, filters, search', what: 'TypeScript modules: no framework, no third-party scripts. Filtering, sorting and matching happen here, so what you look for is never sent anywhere.', files: ['web/boot.ts', 'web/desktop.ts', 'web/mobile.ts', 'web/services.ts', 'web/data.ts', 'web/companies.ts', 'web/company-view.ts', 'web/filters.ts', 'web/opportunities.ts', 'web/matches.ts', 'web/keepfocus.ts', 'web/ask.ts', 'web/modes.ts', 'web/seen.ts'] },
  { id: 'mine', lane: 'browser', name: 'Your data', line: 'Applications, notes, profile', what: 'Kept in this browser’s own database. The backup is a file you save yourself.', files: ['web/mine.ts', 'web/store.ts', 'web/keeper.ts', 'web/backup.ts', 'web/backup-io.ts', 'web/tracker.ts'] },
  { id: 'closest', lane: 'browser', name: 'Closest to you first', line: 'Compares meaning, on your device', what: 'Puts the roles nearest to your profile and résumé on top. A small word model is downloaded once and runs here, with no key and no cost.', files: ['web/semantic/closeness.ts', 'web/semantic/hybrid.ts', 'web/semantic/worker.ts'], libs: [['potion-base-4M', 'The word model, MIT license']], doc: 'docs/SEMANTIC-SEARCH.md' },
  { id: 'describe', lane: 'browser', name: 'Describe it', line: 'Job search in your own words', what: 'Reads a sentence into conditions, compares the work with what every open posting is about, and says why each result is there. It runs in a worker on your device: what you type is not sent, and no AI service is asked.', files: ['web/search/understand.ts', 'web/search/conditions.ts', 'web/search/retrieve.ts', 'web/search/meaning.ts', 'web/search/client.ts', 'web/search/worker.ts', 'web/search/ui.ts', 'web/search/metrics.ts'], libs: [['potion-base-4M', 'The word model, MIT license']], doc: 'docs/AI-SEARCH.md' },
  { id: 'resume', lane: 'browser', name: 'Résumé workshop', line: 'Résumés, letters, interviews', state: 'you', what: 'Writes a résumé or a cover letter for one posting from the ones you saved, scores the résumé, lets you change every line by hand, and gets you ready for the interview. Each project in it links to the address your files or you give. The files are read, scored and made in the browser; the writing is done by the AI service you choose.', files: ['web/customize.ts', 'web/mentions.ts', 'web/cover.ts', 'web/paper.ts', 'web/interview.ts', 'web/posting-link.ts', 'web/project-links.ts', 'web/resume-file.ts', 'web/resume-pdf.ts', 'web/file-text.ts', 'web/ats-worker.ts', 'web/ats-scan.ts', 'web/ats-report.ts', 'web/ats-view.ts'], libs: [['pdf.js', 'Reads a PDF résumé'], ['ATS scanner', 'Scores a résumé against a posting']], doc: 'docs/INTERVIEW-PREP.md' },
  { id: 'free', lane: 'browser', name: 'Free scanners', line: '/ats-scanner and /disc', what: 'Two pages anyone can open from a link: the ATS scanner and the DISC reading of the app, without the app. The file or text is read in that tab and not kept. What jobs ask for comes as one count for every kind of role, so the server is not told which one is yours. With your own key, and only after you agree, the text without contact details goes to the AI service you choose.', files: ['web/ats-page.ts', 'web/disc-page.ts', 'web/scan-form.ts', 'web/scan-ai.ts', 'web/advice.ts', 'web/demand.ts'] },
  { id: 'quick', lane: 'browser', name: 'Quick apply', line: 'Applications made ready', what: 'Makes a role ready for its form, step by step: the résumé with its ATS score, what the form asks, and your details, read from your résumé where you have not typed them. Every value says where it came from, and what is not known is asked. You read each one and send it on the employer’s page: Borderless sends nothing. If you install the Borderless extension, it puts an approved application into the employer’s form in this browser; pressing the form’s button stays with you.', files: ['web/apply/ui.ts', 'web/apply/fill.ts', 'web/apply/ready.ts', 'web/apply/batch.ts', 'web/apply/systems.ts', 'web/apply/store.ts', 'web/apply/packet.ts', 'extension/src/background.ts', 'extension/src/bridge.ts', 'extension/src/filler.ts', 'extension/src/fill.ts', 'extension/src/match.ts'], doc: 'docs/QUICK-APPLY.md' },
  { id: 'insights', lane: 'browser', name: 'Suggestions', line: 'A next step when you are stuck', what: 'Notices four patterns in what you do here, such as many roles read and none applied to, and offers one next step in the message bar, at most twice a day. Help me choose shows one role with its reasons and the steps left. How you work, in Career, shows your hours and where applications stop. Fixed rules in this browser, no AI.', files: ['web/insights.ts', 'web/insights-store.ts', 'web/nudge.ts', 'web/choose.ts', 'web/choose-ui.ts', 'web/insights-ui.ts', 'web/marks.ts'] },
  { id: 'career', lane: 'browser', name: 'Career profile', line: 'What your search says', what: 'How the words in your résumés and LinkedIn text come across (a DISC reading, by fixed rules), your skills, goals, and what your own applications say so far, as facts and patterns. Also the hiring systems you met before. Worked out here from your data and the public data; only a guess or a closer reading you ask for goes to the AI service you choose.', files: ['web/career.ts', 'web/career-stats.ts', 'web/career-ui.ts', 'web/disc.ts', 'web/disc-store.ts', 'web/disc-ui.ts', 'web/disc-view.ts', 'web/linkedin.ts', 'web/goals.ts', 'web/platforms.ts', 'web/platforms-ui.ts', 'web/platforms-data.ts'] },
  { id: 'appinsights', lane: 'browser', name: 'Application insights', line: 'What your applications say', what: 'Reads your applications together: what came back, when the rejections came, and what the postings asked for beside what your résumés show. Each line is a fact, a pattern, a possible explanation or something an employer told you, with the number of applications behind it. Earlier applications come in from a CSV file. Worked out here with no AI; only when you ask, with your own key, the page’s counts and patterns go to the AI service you choose for guesses.', files: ['web/apps-insight.ts', 'web/apps-insight-ui.ts', 'web/apps-insight-store.ts', 'web/apps-csv.ts', 'web/apps-csv-ui.ts'] },
  { id: 'chat', lane: 'browser', name: 'Chat', line: 'Every job a conversation', what: 'The simple way to use the app, over the same records. Set questions about a job are answered here by fixed rules from its posting. What you type yourself goes to your own AI, after you agree, and a quote is shown only if it is in the posting.', files: ['web/chat/ui.ts', 'web/chat/answers.ts', 'web/chat/ai.ts', 'web/chat/list.ts'], doc: 'docs/CHAT.md' },
  { id: 'handsfree', lane: 'browser', name: 'Baby mode', line: 'Say a number or a name', what: 'Gives each job and company a number, and everything else when you ask, and does what you say: words from any dictation app, or from a browser that turns speech into text on your own computer. Nothing you say is saved or sent, and what takes something away waits for a yes.', files: ['web/babymode.ts', 'web/voice.ts', 'web/handsfree.ts'], doc: 'docs/BABY-MODE.md' },
  { id: 'effort', lane: 'browser', name: 'Is it worth applying?', line: 'Six estimates, with reasons', what: 'How hard an application is, how long it takes, how well it matches you, how competitive it is, how likely a person reads it, and all of that together. Fixed rules over what each posting asks; what it does not say moves no score.', files: ['web/asks.ts', 'web/effort.ts', 'web/effort-ui.ts'] },
  { id: 'panel', lane: 'browser', name: 'Before you apply', line: 'A project, and tips for the form', what: 'In a company’s panel: one project to build for its newest role that fits you, with the days there are for it, and what its hiring system says about reading a résumé, with sources. Fixed rules; only a plan you ask for goes to the AI service you choose.', files: ['web/project.ts', 'web/prepare.ts', 'web/ats-tips.ts', 'web/platforms.ts'] },
  { id: 'ask', lane: 'browser', name: 'Ask Borderless', line: 'Questions about the data', state: 'you', what: 'You ask in plain words. The AI may only use read-only lookups that run here, and every company or role it names links to the real one.', files: ['web/copilot.ts', 'web/copilot-tools.ts'], doc: 'docs/COPILOT.md' },
  { id: 'keys', lane: 'browser', name: 'Your key', line: 'Locked in this browser', state: 'you', what: 'Every AI request starts here. The key is stored encrypted and goes only to the service it belongs to. The page is not allowed to connect anywhere else.', files: ['web/vault.ts', 'web/claude.ts', 'web/llm/providers.ts', 'web/llm/openai-compat.ts'], libs: [['Anthropic SDK', 'Talks to Claude']], doc: 'docs/AI-PROVIDERS.md' },

  { id: 'llm', lane: 'ai', name: 'The AI service you pick', line: 'Claude, OpenAI, Gemini, Ollama…', state: 'you', what: 'Checks whether a role is open worldwide, scores it against your profile, writes and answers. You see what a run will cost before it starts. With Ollama it all stays on your computer.', files: ['web/claude.ts', 'web/run.ts'] },
  { id: 'others', lane: 'ai', name: 'Other job boards', line: 'Himalayas and Jobicy', state: 'you', what: 'Claude can search two more job boards through their own MCP servers, with search tools only. The results stay in your browser.', files: ['web/research/research.ts'] },

  { id: 'ios', lane: 'ways', name: 'iPhone and iPad app', line: 'SwiftUI, in the repository', state: 'planned', what: 'Uses the same public API. It is in the repository but not in the App Store yet.', files: ['ios/README.md'] },
  { id: 'aiapp', lane: 'ways', name: 'Your own AI app', line: 'Claude Desktop, Cursor…', what: 'Any app that speaks MCP can ask Borderless directly.', files: ['mcp/README.md'], doc: 'docs/MCP.md' },

  { id: 'lists', lane: 'care', name: 'The lists', line: 'Companies and corrections', what: 'Every company and every correction by hand is a file in the repository, so each change can be seen and undone.', files: ['companies.json', 'data/job_boards.json', 'data/job_board_overrides.json', 'data/office_policies.json', 'data/verifications.json'] },
  { id: 'github', lane: 'care', name: 'GitHub', line: 'Issues, reports, drafts', what: 'Reports, tickets and every proposed change end up here in public. What is personal on the page is covered in the pictures of an issue before it is sent. Only the owner merges.', files: ['web/private.ts', '.github/workflows/test.yml'] },
  { id: 'boardloop', lane: 'care', name: 'Job board loop', line: 'Finds boards that moved', what: 'When a board stops answering, Claude looks for the new one. Plain code has to prove it before a draft is opened. Runs on the owner’s key.', files: ['scanner/loop/run.ts', 'scanner/loop/evidence.ts'], doc: 'docs/BOARD-LOOP.md' },
  { id: 'verify', lane: 'care', name: 'Verification loop', line: 'Checks “hires worldwide”', state: 'off', what: 'Reads what a company’s own pages say about where it hires, and proposes the answer with the exact quote. It is built and waits for the owner to switch it on.', files: ['scanner/verify/run.ts', 'scanner/verify/evidence.ts'], doc: 'docs/VERIFY-LOOP.md' },
  { id: 'evals', lane: 'care', name: 'AI evals', line: 'Known answers for every prompt', what: 'Asks the real prompts about cases with known answers, some of them with planted instructions. Run by hand with a key when a prompt changes.', files: ['scanner/evals/run.ts'], doc: 'docs/EVALS.md' },
  { id: 'mail', lane: 'care', name: 'Resend', line: 'The owner’s sign-in code', state: 'owner', what: 'Sends the one kind of email there is: the owner’s sign-in code.', files: ['scanner/src/auth.ts'] },
];

// [from, to, what flows]
export const WIRES: Wire[] = [
  ['boards', 'scanner', 'open roles, every hour'],
  ['careers', 'scanner', 'roles read off the page'],
  ['feeds', 'scanner', 'news and releases'],
  ['wikidata', 'recheck', 'headquarters'],
  ['lists', 'recheck', 'companies and corrections'],
  ['recheck', 'db', 'which board to read'],
  ['scanner', 'db', 'opened, changed, closed'],
  ['db', 'api', 'public job data'],
  ['db', 'mcp', 'the same data, as tools'],
  ['admin', 'db', 'reviewed companies'],
  ['admin', 'mail', 'a sign-in code to send'],
  ['handsfree', 'app', 'what you say, as a press'],
  ['app', 'panel', 'its roles, stack and news'],
  ['panel', 'keys', 'a posting, when you ask'],
  ['api', 'app', 'companies, roles, history'],
  ['api', 'effort', 'what each posting asks'],
  ['mine', 'effort', 'your skills, level and weights'],
  ['effort', 'app', 'scores to sort and filter by'],
  ['api', 'github', 'a report the owner sends'],
  ['api', 'ios', 'companies and roles'],
  ['mcp', 'aiapp', 'search results'],
  ['app', 'mine', 'what you save'],
  ['mine', 'closest', 'your profile and résumé'],
  ['closest', 'app', 'the order'],
  ['api', 'describe', 'what each posting is about'],
  ['mine', 'describe', 'your profile, when you ask for it'],
  ['describe', 'app', 'the closest roles, and why'],
  ['mine', 'resume', 'your résumés'],
  ['mine', 'career', 'résumés, applications and answers'],
  ['api', 'free', 'what jobs ask for, by kind of role'],
  ['free', 'llm', 'the text, once you agree'],
  ['api', 'quick', 'what a role’s form asks'],
  ['mine', 'quick', 'your details, résumés and saved roles'],
  ['mine', 'insights', 'roles opened, drafts and applications'],
  ['mine', 'appinsights', 'applications and the postings’ words'],
  ['api', 'chat', 'the text of a posting'],
  ['mine', 'chat', 'what you kept and sent, both ways'],
  ['chat', 'keys', 'your question, once you agree'],
  ['app', 'ask', 'read-only lookups'],
  ['app', 'keys', 'roles to check'],
  ['resume', 'keys', 'a posting and your résumé'],
  ['ask', 'keys', 'your question'],
  ['keys', 'llm', 'one request, with your key'],
  ['llm', 'others', 'searches, read-only'],
  ['boardloop', 'github', 'a draft with proof'],
  ['verify', 'github', 'a draft with the quote'],
  ['boardloop', 'llm', 'evidence, on the owner’s key'],
  ['verify', 'llm', 'pages, on the owner’s key'],
  ['evals', 'llm', 'test cases'],
  ['github', 'lists', 'what the owner merged'],
];

// Each step: [from, to, what happens]. The pair must be a wire above.
export const PATHS: Path[] = [
  { id: 'job', name: 'How a new job reaches you', steps: [
    ['boards', 'scanner', 'A company posts a role on its own board. Within the hour the scanner has read it.'],
    ['scanner', 'db', 'It is new, so it is written down as opened, with the time.'],
    ['db', 'api', 'The API includes it in its next answer.'],
    ['api', 'app', 'Your browser gets it with everything else and filters it there.'],
    ['closest', 'app', 'If you switched it on, the role lands near the top when it is close to what you do.']] },
  { id: 'check', name: 'Is this role really worldwide?', steps: [
    ['app', 'keys', 'Code drops the clear cases first, which is free. The rest needs reading.'],
    ['keys', 'llm', 'You see the price and press Run. The posting goes to the AI service with your key, not through Borderless.'],
    ['app', 'mine', 'The answer and its reason are saved here, so the same role is not paid for twice.']] },
  { id: 'quick', name: 'An application made ready', note: 'Your details never go to Borderless. The server is asked only what the form of a posting asks. What you approved goes into the employer’s form by your hand, or by the extension in this browser at your click.', steps: [
    ['api', 'quick', 'The server reads what the form of the role asks from its hiring system’s public page, and hands it on.'],
    ['mine', 'quick', 'Your details, the résumé that fits and the letter for the role go into it here. You approve it, and send it on the employer’s page. The extension, if you have it, fills that page from what you approved; it never presses the button.']] },
  { id: 'resume', name: 'A résumé for one posting', steps: [
    ['mine', 'resume', 'It picks the best parts of all the résumés you saved.'],
    ['resume', 'keys', 'The posting and those parts are sent, and the answer is checked for anything your résumés never said.'],
    ['keys', 'llm', 'Up to three rounds, until the score is good. You download it as Word or PDF.']] },
  { id: 'askflow', name: 'Asking a question', steps: [
    ['app', 'ask', 'You ask who hires support people from Asia. The lookups run on data your browser already has.'],
    ['ask', 'keys', 'Your question and what the lookups found are put together.'],
    ['keys', 'llm', 'The answer comes back with links to the real roles and companies.']] },
  { id: 'aiapps', name: 'From your own AI app', steps: [
    ['db', 'mcp', 'The MCP server reads the same public data as the site.'],
    ['mcp', 'aiapp', 'Claude Desktop or Cursor asks, and gets roles with their links. No key for Borderless.']] },
  { id: 'fix', name: 'When a board moves', steps: [
    ['boardloop', 'llm', 'A board failed three times. Claude reads the company’s pages and says where the jobs went.'],
    ['boardloop', 'github', 'Code proves it, tests it, and opens a draft.'],
    ['github', 'lists', 'The owner looks at the proof and merges.'],
    ['lists', 'recheck', 'After the next deploy the re-check picks up the new board.'],
    ['recheck', 'db', 'The hourly scan follows it from then on.']] },
];
