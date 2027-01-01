// What changed in each version (#326), newest first: /changelog draws it, and the version number in
// the app opens it. Each version step adds its entry here (changelog.test.ts checks that the newest
// one is the version in version.js). Written for the people who use the app: what you can do now
// that you could not, or what no longer goes wrong. From the git log; nothing invented.

export const KINDS = { new: 'New', better: 'Better', fixed: 'Fixed' } as const;
export type Kind = keyof typeof KINDS;
export interface Release { version: string; date: string; title: string; items: [kind: Kind, text: string][] }

export const CHANGES: Release[] = [
  { version: '1.10.0', date: '2027-01-01', title: 'Your data in your hands, and a reason for a no', items: [
    ['new', '⇅ Your data, in ☰ More and in the phone’s settings: export everything to one file, import it again, or erase everything. Erasing asks first whether you want to export, and nothing goes before you type the word.'],
    ['new', 'Say why you were turned down: region not allowed, no work permit, role closed, salary too far apart, or not enough experience. A no about where you live or a closed role does not count against the résumé lines you sent.'],
    ['new', 'Add an application at an employer Borderless does not have, and it asks whether to add the employer, with its website and careers page. They stay in your browser; you can also ask for the employer with a public GitHub issue that you send yourself.'],
    ['new', 'In Career, the side panel is now about you: follow-ups due, applications with no answer yet, and what your postings ask for that your résumés do not show.'],
    ['better', 'Coming back from About, Wiring or another page shows the list at once, without loading it all again. The newest data follows by itself.'],
    ['better', 'Point at a part of a DISC bar to see what it is, its score and what it is made of.'],
    ['better', 'Reading your LinkedIn profile starts with the quick way, the PDF of your profile, instead of the slow data export. Your text is in front of you once the file is read.'],
    ['fixed', 'The page no longer scrolls past the bottom into empty space.'],
    ['better', 'The pages about the project link to TypeScript next to Loops.'],
  ] },
  { version: '1.9.0', date: '2027-01-01', title: 'How your words come across', items: [
    ['new', 'A DISC reading of your résumés: how much the words speak of dominance, influence, steadiness and conscientiousness, and of 13 traits such as leadership and analytical thinking. Press a trait to see the lines behind it. With too few lines it says so instead of guessing.'],
    ['new', 'Read your LinkedIn profile the same way. Give it the data export LinkedIn sends you, the PDF of your profile, or the text. Borderless never goes to LinkedIn itself.'],
    ['new', 'Put a résumé beside LinkedIn, or beside an older version, and see what changed. Every reading is kept in your browser until you delete it, and you can read as often as you like.'],
    ['new', 'The reading is free and needs no key. With an AI key, ✦ AI can look for the lines instead, also in other languages. It shows what it sends and about what it costs first, and a quote that is not in your text is left out.'],
    ['better', 'Career is now an area of its own, one press from anywhere, on the computer and on the phone. Career profile has moved there from Intelligence, with a short summary on top.'],
    ['fixed', 'On a phone, the bars under “What your postings keep asking for” in Career profile show their color again.'],
  ] },
  { version: '1.8.1', date: '2027-01-01', title: 'You are asked first, and it all loads faster', items: [
    ['better', 'No paid AI run starts when you open the page. You see the cost first, and can turn on small automatic runs in ✦ AI settings. When the price of a model is not known, Borderless says so and always asks.'],
    ['better', 'Customize résumé first shows which résumés it sends, to which AI service and for about how much. Nothing goes until you press the button.'],
    ['better', 'The first visit loads faster: the app comes in a few files instead of 78, and your browser keeps them until they change. Company pages and their history open faster too.'],
    ['better', 'An AI key is never saved on your device in plain text. Where the browser cannot encrypt it, it is kept for the tab only, and the settings say why. Keys of every supported AI service are cut out of error messages.'],
    ['better', 'Backups keep your AI service, models and prices, never those keys. Restoring merges watchlist marks and interview preps one by one, and no longer loses a Claude key the file holds.'],
    ['better', 'A check of an employer’s own pages counts as high confidence for 90 days, then as medium.'],
    ['fixed', 'An employer you hide is hidden in every list, including roles read from careers pages and postings shared by two employers.'],
    ['fixed', 'The app opens on the right company for your own stack, watchlist and hidden employers.'],
    ['fixed', 'The ATS score of your main résumé is measured the same way as the new one, so the difference is real.'],
    ['fixed', 'Roles marked “in-person” count as office work, and a limit to Indiana no longer fits someone in India.'],
    ['fixed', 'Start over in ✦ Ask no longer mixes the old answer into the new conversation.'],
    ['fixed', 'Adding documents in two tabs at once keeps both.'],
    ['fixed', 'The company count is right again: 2,797 employers listed.'],
    ['fixed', 'iPhone app: saved roles keep their name after they close and can be removed, office and hybrid roles are no longer listed as remote, and evidence is told in words, not a percentage.'],
  ] },
  { version: '1.8.0', date: '2027-01-01', title: 'Cover letters, your career profile, and goals', items: [
    ['new', 'Cover letters: build one from your résumés, your earlier letters and the posting, then change it by hand and download it as Word or PDF. It works without AI too.'],
    ['new', 'Career profile: in Intelligence, your skills by kind and what your own applications say so far, with facts, patterns and guesses kept apart.'],
    ['new', 'Goals: see how many jobs you applied for today, this week and this month, and set the number you want to reach.'],
    ['new', 'Hiring systems: see which system each employer takes applications through. When you applied to another employer on the same one, a note says so, and a page tells what is known about it.'],
    ['new', 'This changelog. The version number at the bottom of every page opens it.'],
    ['better', 'Customize résumé asks whether you have the experience a posting wants and your résumé does not show, and remembers what you answer.'],
    ['better', 'The finished résumé shows as the page it will be, and you can change any line by hand.'],
    ['better', 'Clicking Borderless at the top left takes you home.'],
    ['better', 'Updating the site no longer shows a 502 error for a moment.'],
    ['fixed', 'PDFs no longer stop at a letter they cannot show: Hawaiʻi, curly apostrophes and most alphabets work.'],
    ['fixed', 'Customize résumé never writes what you have not done, and asks for the year when a course or degree has none.'],
    ['fixed', 'Applications sorted by newest: two from the same day are now in the order you applied.'],
  ] },
  { version: '1.7.5', date: '2027-01-01', title: 'Where you can work, read more carefully', items: [
    ['fixed', 'The Where filter: “Remote, excluding US” is open to everyone else, “US (Global team)” is not worldwide, and a limit in the text counts even when the location says worldwide.'],
    ['fixed', 'Salary ranges such as “$120k - $150,000” show the right numbers.'],
    ['fixed', 'A job board that could only be read in part no longer changes what is listed as open.'],
  ] },
  { version: '1.7.4', date: '2027-01-01', title: '744 more employers', items: [['new', '744 employers from a second research file: 2,796 listed in all. Borderless can follow the openings of 662 of the new ones.']] },
  { version: '1.7.3', date: '2026-12-31', title: 'Written in TypeScript', items: [
    ['better', 'The whole app moved to TypeScript, and the TypeScript page tells how it went.'],
    ['fixed', 'Mistakes the move turned up: an AI run that never ended, dragging in three games, and Trends.'],
  ] },
  { version: '1.7.2', date: '2026-12-31', title: '325 more employers', items: [['new', '325 employers from a research file: 2,134 listed in all.']] },
  { version: '1.7.1', date: '2026-12-31', title: 'Every issue closed', items: [['better', 'The Quality page shows all 273 issues filed until then as closed.']] },
  { version: '1.7.0', date: '2026-12-31', title: 'A second audit, fixed', items: [
    ['better', 'Your AI key is read once and stays hidden, and what you spend is counted in one place, article summaries and Ideas included.'],
    ['better', 'The server limits how often it can be asked, and one error can no longer stop it.'],
    ['fixed', 'The list of employers you hid stays open when the page redraws.'],
  ] },
  { version: '1.6.0', date: '2026-12-31', title: 'A map of the backend', items: [
    ['new', 'The Backend page: every route, table and service, with nine requests to follow from start to end.'],
    ['new', 'A page that is not there shows a globe to search for it.'],
  ] },
  { version: '1.5.0', date: '2026-12-31', title: 'Any AI, interview prep, and Ask', items: [
    ['new', 'Use OpenAI, Gemini, OpenRouter or Ollama instead of Claude.'],
    ['new', 'Interview prep for a role you saved or heard back about, and Ask, which answers questions about the page you are on.'],
    ['new', 'Ask Borderless from Claude, Cursor or any other MCP app.'],
    ['new', 'What works: the résumé lines that came before your interviews.'],
    ['new', 'Closest to you first: rank roles by how near they are to your profile, worked out in your browser.'],
    ['new', 'Hide an employer, or note its limit on applications.'],
    ['new', 'The Wiring page: how the parts of Borderless fit together.'],
    ['better', 'PDFs are read in your browser, and a résumé can go straight to its application.'],
  ] },
  { version: '1.4.1', date: '2026-12-31', title: 'A job board that moved', items: [['fixed', 'Nuitée’s openings are read from its new job board.']] },
  { version: '1.4.0', date: '2026-12-31', title: 'All your résumés at once', items: [['better', 'Customize résumé takes lines from every résumé you saved, PDFs included. You can turn any of them off.']] },
  { version: '1.3.1', date: '2026-12-31', title: 'A small repair', items: [['fixed', 'Resetting the app while it is saving no longer counts as an error.']] },
  { version: '1.3.0', date: '2026-12-31', title: 'Customize résumé, and Research for everyone', items: [
    ['new', 'Customize résumé: shape it to a posting, and download it as Word or PDF.'],
    ['new', 'Research is open to everyone with their own Claude key.'],
    ['new', 'Add an application you made somewhere else.'],
    ['new', 'The Loops page: the checks that run by themselves.'],
    ['better', 'An issue you file can show a picture of what you picked on the page.'],
    ['better', 'The screen appears at once on opening.'],
  ] },
  { version: '1.2.1', date: '2026-12-31', title: 'Small repairs', items: [
    ['new', '53 more startups, and a filter that shows only startups.'],
    ['fixed', 'Drafts written in two tabs are both kept.'],
    ['fixed', 'The reset warning names the files and drafts you would lose.'],
    ['fixed', 'PandaDoc’s openings are read from its new job board.'],
  ] },
  { version: '1.2.0', date: '2026-12-31', title: 'Look ahead, and a place for résumés', items: [
    ['new', 'Look ahead: what employers may open next, from what they did before.'],
    ['new', 'A workspace for résumés and letters, beside the posting.'],
    ['new', 'Applications have a timeline.'],
    ['new', 'Say your citizenship, languages, level and how soon you need work, and the roles follow.'],
    ['better', 'Employers that are hiring come first, and you can sort by size.'],
    ['better', 'Old postings no longer show among New jobs.'],
  ] },
  { version: '1.1.2', date: '2026-12-22', title: 'A new icon', items: [['better', 'A new app icon, a small heat grid of hiring, on the web and iOS.']] },
  { version: '1.1.1', date: '2026-12-22', title: 'An audit, fixed', items: [
    ['better', 'The app works better with a keyboard and a screen reader, and links to it show a preview.'],
    ['fixed', 'An employer no longer shows another one’s job board, and very long Workday lists are read to the end.'],
    ['fixed', 'Regions, ages and dates in postings are read right.'],
    ['fixed', 'A sudden drop in openings is checked again the next day before it counts.'],
  ] },
  { version: '1.1.0', date: '2026-12-18', title: 'Much faster to open', items: [['better', 'The first company shows after 1.8 MB of download instead of 16 MB.']] },
  { version: '1.0.0', date: '2026-12-17', title: 'The first numbered version', items: [
    ['new', 'The matrix of hiring by month, the watchlist, open roles, your applications and Intelligence, on a computer and a phone.'],
    ['new', 'The Features page, and the version number at the bottom of every page.'],
  ] },
];
