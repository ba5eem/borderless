# Free ATS and DISC scanners, and the same readings in the app

**Why.** Two free pages people want to recommend, because they are more honest and more specific than the usual
résumé checkers. Borderless is found through them; nobody is pushed into it. The app's own scanners get the same results.

**Approved in conversation on 2027-01-02**, with live job demand in the first version and the app brought up to the same level.

## What is made

- `/ats-scanner` and `/disc`: paste or upload, Scan, results. No account, no menu, no limit on scans, no AI needed.
- ATS results: the score (only beside a job description), the four part scores, three fixes, missing skills, what jobs ask for now. Folded: recruiter searches, what the scanner read, hiring systems' own tips, every check.
- DISC results: the four shares, a short reading, the limits. Folded: traits with the lines behind them, tips. Beside a posting when one is given.
- Enhance with AI: closed until asked for. Own key, held in memory only; a tick of consent before anything is sent; about what it costs.
- In the app, one full ATS report, drawn by the same code: Résumés & letters (the file itself), the job workspace, Customize résumé, Quick apply. The DISC card gets the short reading.

## Rules

- Scanning happens in the browser. No résumé, posting or job title is sent to the Borderless server: the page fetches one public summary of job demand for every kind of role and picks from it here.
- Nothing of a visitor is stored by the two pages: no file, text, result or key.
- No overall score without a job description, and no score is called a prediction. Missing means “not found in the text”.
- Demand says “of the remote roles Borderless tracks whose text it could read”, never “of the market”; under 30 such roles there are no percentages.
- An AI's rewrite is shown only when its “before” is in the résumé and its “after” brings in no number and no known skill that is not there.
- AI prompts for advice are new and have no eval suite yet. The page says to check them.

## Approaches

1. **Plain pages on the app's engines, drawn by shared modules (chosen).** Small to load, one place for the rules and the look.
2. A view inside the app: loads the whole app, and cannot be found or shared as a page.
3. A scan on the server: would send résumés away from the browser, which Borderless promises never to do.

## Left to the builder

Layout, names of files, the exact words, which skills are listed first.
