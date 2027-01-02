# Quick apply

**⚡ Quick apply** is a button on every role (issues #415, #430) and a tab in Applications. The button goes through one
application step by step, over whatever page you are on; the role need not be saved first. The tab lists the roles you
started, prepares the ones you saved all at once, and lets you remove any.

Borderless does not send an application. The reason is in [What was looked into](#what-was-looked-into): no hiring
system takes one from outside without the employer's own key.

## What it does

1. **Your résumé.** The one that fits is chosen: one made for the role, else the one of yours that names the most of the
   skills asked for. Beside it are its ATS score for this posting (the scanner of Customize résumé, in the browser, free),
   its DISC reading, and which of the four the posting's own words ask more of than the résumé shows. Where the words of
   the posting are not known (an employer with no job board), a link opens its page and you paste them there, once for
   every window that needs them. *Build a résumé for this role* opens Customize résumé. The AI runs only when you press
   its button there, because it costs money on your own key; what it makes is attached to the application by itself,
   unless you chose another one since. A cover letter works the same way.
2. **What the form asks.** The server reads the form, and each box that can be filled is. Your details (name, email,
   phone, links, where you live) come from what you typed once, else from your résumé and preferences, marked *Found*.
   A name or email typed into a form is kept in your details too. Work history, education and skills are not copied:
   they stay in your résumés and on the Career page.
3. **Submit on their page.** When nothing is missing, *Looks right: open the employer's form* opens it in a new tab. That
   press is your approval (with [the extension](#the-extension), *Looks right: fill the form for me* is the same press), and it is written down with a fingerprint of what you approved: if a detail, an answer or what a
   file says changes afterwards, the approval lapses and you are asked again. A new score for the same résumé changes nothing. Each answer has a *Copy* beside it. Back here, *I
   sent it* marks the role applied, with the résumé and letter that went with it and a confirmation number if you got one.
   Saying *Yes* to "Did you apply?" does the same. Borderless cannot see the employer's system, so this is what you said.

The first time a form is about to open, a small box lists the steps from there: who puts the answers in (you, or the
extension), where *Copy* and the files are, and that you press the form's own button. When the form opens empty it says why:
the extension is not in this browser, or it does not know this hiring system (Ashby, for one). *Don't show this again*
turns the box off, for the forms you fill and the ones the extension fills separately; *How this works* brings it back.

One button at the bottom always says what is next ("Next: answer “…”") and takes you to it. It is never greyed out.

**Remove** takes a role out of the tab, and what was prepared for it is forgotten. It stays in your other lists, is not
offered in the tab again by itself, and can be brought back with Undo or with the button on the role.

**Four lists** in the tab say what each application needs:

| List | Meaning |
|---|---|
| Ready to send | Everything the form requires is there. |
| Needs your input | The form was read, and something in it is still yours to answer. |
| Finish on the employer's page | Your details and files are ready. Its questions show only on its own page. |
| Cannot be prepared here | The role is closed, has no link, or is on a page Borderless knows nothing about. |

A role you already applied to is said to be so before you open the form, and so is an employer whose limit you reached.

## Where each value comes from

Every box carries a mark:

| Mark | Meaning |
|---|---|
| Yours | You typed it, or it is a file you added. |
| Found | Read from your own résumé or preferences, and where. Used, and shown for you to check, until you save your own. |
| Written here | A résumé or letter an AI service wrote here from your own files. |
| Suggested | Worked out from what you said. It is not used until you confirm it. |
| Needs you | Required, and nothing is known. Nothing is guessed. |
| Empty | Not required, and nothing is known. |
| On their page | Left for you on the employer's page. |

Rules that do not bend (`web/apply/fill.ts`):

- **Nothing is made up.** A box with no answer of yours stays empty.
- **A box you empty stays empty** for that application, whatever your details or saved answers say, also when the
  extension fills the form. *Put it back* undoes it.
- **Links, pay and notice go only into a box of one line whose whole label names them** ("LinkedIn profile", "Salary
  expectations"). "How did you hear about us? (LinkedIn, a friend)" and "What are your salary expectations?" are questions: yours to answer, and kept for the same question.
  Only a LinkedIn address is kept as your LinkedIn, and so on. A detail that is not such a link is shown to you as wrong, put into no form, and never removed by itself.
- **Your right to work is never answered for you.** Where you named a country you may work in, and the question or the role
  names that country, an answer is suggested and waits for you to confirm it: *Yes* to "Are you authorized to work in the US?", *No*
  to "Do you require sponsorship?". Worded in any other way ("... without sponsorship?"), or asking both at once, it gets no
  suggestion, and a country you did not name is never a reason to suggest *No*. An answer you gave before to the same
  question is also only suggested, because the same words can mean another country.
- **Voluntary questions about who you are** (gender, race, disability, veteran status) and **consent boxes** are not
  answered and not kept. They are listed as left for the employer's page.
- **An answer you approved** is kept for the same question in the same words, and only where the form offers that
  choice. You can turn this off for one answer, and see or forget all of them under *Saved answers*.
- **A name is read only where it is plainly one** (`nameOnTop` in `web/apply/details.ts`): the name line of a résumé made
  here, or a first line of two to four capitalised words, none of them a heading or a job title, with an email, phone or
  LinkedIn address in the lines right under it. Anything else is left for you to type.

## Your data

Everything is in this browser (IndexedDB `kv.quickApply`): your details, saved answers, which roles you removed, and the
newest 300 prepared applications, each with a dated list of what happened (prepared, answered, approved, opened, sent), and which steps you asked not to see again. It is part of the
backup file, and Erase everything deletes it.

The server is asked two things, by the number of a posting: `GET /api/postings/:id/form` and `GET /api/postings/:id`.
Nothing you typed goes with them. The page's Content-Security-Policy lets the browser talk to no hiring system, so the
server reads the form from the system's public page and keeps it in memory for six hours, the same for everyone.
When the employer's board is not read any more, the answer carries the day the role was last seen, and the application
says that it may be gone.

With [the extension](#the-extension), an approved application also goes from this page to the employer's form, inside
your browser and at your click. It passes no server of Borderless on the way.

## The parts

| File | What |
|---|---|
| `web/apply/systems.ts` | One entry for each hiring system: whether its form can be read, why you send, and the sources read |
| `scanner/src/ats/forms.ts` | The server's readers: Greenhouse (its feed) and Lever (its application page), with the cache |
| `web/apply/details.ts` | Your details, saved answers, and what a résumé or your profile suggests |
| `web/apply/fill.ts` | What kind of box a field is, what goes in it, and the mark it gets |
| `web/apply/ready.ts` | The checks, what is next, the four lists, the résumé and letter chosen, duplicates |
| `web/apply/batch.ts` | Preparing one role or many, three at a time |
| `web/apply/store.ts` | Keeping it, with the trail of what happened |
| `web/apply/ui.ts` | The steps for one role, and the tab |
| `web/apply/packet.ts` | What is handed to the extension, and which form it is for |
| `extension/` | The browser extension that fills the employer's form ([below](#the-extension)) |

**A new hiring system** is one entry in `systems.ts`. To read its questions too, add a reader to `FORM_READERS` in
`forms.ts` (a function from a posting to its fields) and set `reads: 'form'`. Nothing else changes.

## What was looked into

Read on 2027-01-01. The links are also in `systems.ts`, each with its date.

| System | Can the form be read? | Can an application be sent from outside? |
|---|---|---|
| Greenhouse | Yes. The public Job Board API gives every question of a job with `?questions=true`. | No. `POST` needs the employer's API key, and Greenhouse says never to put that key in a page. [Source](https://developers.greenhouse.io/job-board.html#submit-an-application) |
| Lever | Yes, from the public `/apply` page. The public feed has no questions. | No. The API needs a key made by the employer's administrator, and the page has a CAPTCHA. [Source](https://github.com/lever/postings-api#apply-to-a-job-posting) |
| Ashby | Not from a documented public address. The form is given to the employer's key. | No. `applicationForm.submit` needs the employer's key with the right to write candidates. [Source](https://developers.ashbyhq.com/reference/applicationformsubmit) |
| Workable | Not from a documented public address. | No. Creating a candidate needs an access token from the employer's account. [Source](https://workable.readme.io/reference/job-candidates-create) |
| Workday and the rest | Not looked into yet. | Not looked into yet. |

Ashby's own page uses an address that is not documented for others. It is not used here: a listing open to the public
does not mean its form is open to other software.

### Filling the employer's page by software

Three ways were weighed:

| Way | Verdict |
|---|---|
| A browser run by the Borderless server (Playwright) | Rejected. Your details and résumé would pass through the server, which the project forbids. It would also meet CAPTCHAs, which are not to be worked around. |
| A browser extension you install | **Built** ([the extension](#the-extension)). It fills the employer's page in your own browser from what you approved, and you press Send. |
| A small program on your own computer | Possible, on the same terms, for people who would not install an extension. Not built. |

## The extension

A browser extension (`extension/`) for Chrome, Edge and Brave on a computer. When an application is ready,
Quick apply shows **Looks right: fill the form for me**. That press is your approval. It opens the employer's form in a new tab, puts in what you approved, reads
every box back, and shows on the form what it filled, what it could not, and what is left for you. You read the form,
answer the rest, pass the CAPTCHA if there is one, and press the form's own button. Then you say **I sent it** in
Borderless, as before.

### What it never does

- **It never sends.** Nothing in it presses a form's button or calls one (`scanner/test/apply-packet.test.ts` reads the
  built code for it).
- **It fills only what you approved.** A suggestion you did not confirm, a box you left empty (said to be so where you emptied it), a voluntary question
  about who you are and a consent box are named under "Left for you" and not touched. If you change the application
  after approving, the approval lapses, and the next press approves it as it is then.
- **It fills only the form the application was made for.** The application names the hiring system, the employer's
  board and the job. It is given to one tab, the one opened for it, and there only to the page or the frame that is that form.
- **It touches no CAPTCHA**, signs in nowhere, and makes no request of its own. It has no server.
- **It keeps nothing.** One application at a time, in the browser's memory (`chrome.storage.session`, which pages
  cannot read). It is dropped as soon as the form is filled. Then only the form's own page still has it, for *Fill again*. When
  that page goes away it gives the application back for 20 seconds, so that a form that loads again (after an error, or as a
  next step) is filled again. Your press on the form wakes the extension's background part, so that it is there to take it. An application whose form was never filled is dropped when the form's tab is closed, when the browser is closed, and
  is given to no page after 30 minutes. What stays until then is which role's form it was.
- **It asks for little.** The permission `storage`, and to run on six addresses: `job-boards.greenhouse.io`,
  `boards.greenhouse.io`, `jobs.lever.co` and the European ones, `job-boards.eu.greenhouse.io`,
  `boards.eu.greenhouse.io`, `jobs.eu.lever.co`, plus the Borderless site it was built for. It cannot
  read your tabs or any other site.

### What you should know

**Attaching a file gives it to the hiring system at once.** Both forms upload a résumé the moment it is attached,
before you press anything: Greenhouse to its file store, Lever to its own address, where it also reads the file and
writes what it finds into the boxes. This is what happens when you pick the file by hand too. The button says so.

**Where you live is yours to pick.** Both forms take a place only from a list they look up as you type. Which place
is meant is your choice, so the extension leaves that box and says why.

### How it works

| Part | File | What |
|---|---|---|
| The packet | `web/apply/packet.ts` | One approved application: each field by the name its form uses, its value or file, and what is left for you. Also which address is which form. Shared by the page and the extension |
| The bridge | `extension/src/bridge.ts` | Runs on the Borderless page only. Passes window messages between the page and the extension, and says the extension is there |
| The background part | `extension/src/background.ts` | Checks the packet, opens the form's own page, holds the packet for that tab until the form is filled, and passes the result back |
| The filler | `extension/src/filler.ts`, `fill.ts`, `match.ts`, `panel.ts` | Runs on the six form addresses. Asks whether an application waits for this form, fills it, reads it back, shows the result |
| The button in the toolbar | `extension/popup.html`, `extension/src/popup.ts` | Says what the extension does on the page in front, and the steps (#506). Not needed to fill a form. It asks the extension's own part in that page, so it needs no right to read your tabs; on any other page it says that there is nothing to do |

The page gives the form's address, but the extension decides what to open: the address itself when that is the form,
else the hiring system's own page of the same form (`formUrl`). An employer may show a Greenhouse form inside its own
site, where the extension does not run.

What a form does was found on real forms on 2027-01-01 (GitLab, Airtable and Algolia on Greenhouse; ActiveCampaign on
Lever), with made-up values, every request that sends anything refused, and nothing submitted:

| | Greenhouse | Lever |
|---|---|---|
| The page | Made with React | A plain form |
| A box is found by | Its `id`, which is the name the public feed gives (`first_name`, `question_123`) | Its `name` (`name`, `urls[LinkedIn]`, `cards[…][field0]`) |
| Text | Set with an `input` event, or the page puts its own value back | Set with an `input` event |
| One choice | A list that opens on the Down key while it has the focus; a click on the option chooses. A press of the mouse made by a script does not open it | Radio buttons |
| Several choices | Checkboxes beside their words | Checkboxes |
| A phone number | The page writes it its own way, so it is compared by its digits | Kept as typed |
| A file | Given to the page's file input; uploaded at once | Given to the page's file input; uploaded and read at once. Your values are put in after that, so they are the last word |
| Where you live | From a looked-up list only: left to you | From a looked-up list only: left to you |

A form that changes its build can break any of this. That is why every box is read back and a box that did not take
is said to be "Not filled", with the reason, never counted as done.

### Installing it

It is not in a browser's store yet. Build it and load the folder:

```bash
cd scanner
npm run build:extension
```

Then open `chrome://extensions`, switch on Developer mode, press **Load unpacked** and choose `dist/extension`. Reload the Borderless tab once, so that the page and the extension find each other. Every
run of the tests on GitHub also keeps the built folder as `borderless-extension`, to download without building.

For a Borderless you run yourself, build it for your address, or it will not see your page:

```bash
node scripts/build-extension.ts --site https://your.host
```

Give the port too if it has one (`http://192.168.1.5:3000`). `http://localhost` without one means any port.

Its version is the app's. Nothing built is kept in the repository.

## Not built yet

- The extension in a browser's store, and for Firefox. Phones have no extensions of this kind: there you copy each value.
- Filling forms of any system but Greenhouse and Lever, and choosing where you live from a form's list.
- Reading the forms of Ashby, Workable, Workday and others.
- Writing cover letters for many roles at once. A letter is written one role at a time, in ✦ Write a cover letter,
  because each costs money on your own key and is yours to read.
- Checking with the employer that an application arrived. Borderless only knows what you tell it.

## Tests

`scanner/test/apply-forms.test.ts` (the readers and the cache), `quick-apply.test.ts` (filling, the right-to-work rule,
readiness, approval, duplicates), `quick-apply-store.test.ts` (preparing, keeping, backup), `api.test.ts` (the route),
and two journeys in `scanner/browser/journeys/quick-apply.ts` (desktop and phone).

The extension: `scanner/test/apply-packet.test.ts` (the packet, which form an address is, what the extension accepts,
and the built code), `extension.test.ts` (which choice is meant, and the background part, the bridge and the filler on a
stand-in for the browser) and two journeys with the real extension loaded in Chromium. No journey reaches a hiring system:
the two forms are stand-ins (`scanner/browser/forms.ts`, `forms-page.ts`) built to behave as the real ones were found
to, and that browser can reach this computer only. A stand-in proves the extension against what was seen on
2027-01-01, not against what a hiring system does today; try it on a real form, without sending, after either changes.
