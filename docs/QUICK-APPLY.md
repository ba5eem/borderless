# Quick apply

**⚡ Quick apply** is a button on every role (issues #415, #430) and a tab in Applications. The button goes through one
application step by step, over whatever page you are on; the role need not be saved first. The tab lists the roles you
started, prepares the ones you saved all at once, and lets you remove any.

Borderless does not send an application. The reason is in [What was looked into](#what-was-looked-into): no hiring
system takes one from outside without the employer's own key.

## What it does

1. **Your résumé.** The one that fits is chosen: one made for the role, else the one of yours that names the most of the
   skills asked for. Beside it are its ATS score for this posting (the scanner of Customize résumé, in the browser, free)
   and its DISC reading. *Build a résumé for this role* opens Customize résumé. The AI runs only when you press its button
   there, because it costs money on your own key; what it makes is attached to the application by itself, unless you chose
   another one since. A cover letter works the same way.
2. **What the form asks.** The server reads the form, and each box that can be filled is. Your details (name, email,
   phone, links, where you live) come from what you typed once, else from your résumé and preferences, marked *Found*.
   A name or email typed into a form is kept in your details too. Work history, education and skills are not copied:
   they stay in your résumés and on the Career page.
3. **Submit on their page.** When nothing is missing, *Looks right: open the employer's form* opens it in a new tab. That
   press is your approval, and it is written down with a fingerprint of what you approved: if a detail, an answer or a
   file changes afterwards, the approval lapses and you are asked again. Each answer has a *Copy* beside it. Back here, *I
   sent it* marks the role applied, with the résumé and letter that went with it and a confirmation number if you got one.
   Saying *Yes* to "Did you apply?" does the same. Borderless cannot see the employer's system, so this is what you said.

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
- **Your right to work is never answered for you.** Where you named a country you may work in, and the question names
  that country, *Yes* is suggested and waits for you. *No* is never suggested. An answer you gave before to the same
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
newest 300 prepared applications, each with a dated list of what happened (prepared, answered, approved, opened, sent). It is part of the
backup file, and Erase everything deletes it.

The server is asked two things, by the number of a posting: `GET /api/postings/:id/form` and `GET /api/postings/:id`.
Nothing you typed goes with them. The page's Content-Security-Policy lets the browser talk to no hiring system, so the
server reads the form from the system's public page and keeps it in memory for six hours, the same for everyone.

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
| A browser extension you install | Possible. It would fill the employer's page in your own browser from what Quick apply prepared, and you would press Send. It needs its own review and store listing. |
| A small program on your own computer | Possible, on the same terms, for people who would not install an extension. |

None is built. The prepared application is already in the shape either would need: each field by the name its form
uses, its value, and your approval with a fingerprint of what you approved.

## Not built yet

- Filling the employer's page for you (above). Today you copy each value, or type it.
- Reading the forms of Ashby, Workable, Workday and others.
- Writing cover letters for many roles at once. A letter is written one role at a time, in ✦ Write a cover letter,
  because each costs money on your own key and is yours to read.
- Checking with the employer that an application arrived. Borderless only knows what you tell it.

## Tests

`scanner/test/apply-forms.test.ts` (the readers and the cache), `quick-apply.test.ts` (filling, the right-to-work rule,
readiness, approval, duplicates), `quick-apply-store.test.ts` (preparing, keeping, backup), `api.test.ts` (the route),
and two journeys in `scanner/browser/journeys.ts` (desktop and phone).
