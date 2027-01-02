# Hands-free

Use the page without a mouse or keyboard (issue #447). Turn it on with **☰ More → 🎙 Hands-free**, or in **Settings** on a phone.

Say a number, or the name on the button. Numbers come in steps, so that the page stays readable (issue #500):

1. **Each job has one number**, in a gutter of its own to its left. “Save job 3” does it at once.
2. **Say a job's number** and it gets a border, and its own buttons are numbered from one. “Go back” returns to the jobs.
3. **“Show actions”** numbers everything else you can press. “Hide actions” leaves only the jobs again.

Where there are no jobs, as in a form or the company table alone, everything has a number from the start.

| Say | What happens |
|---|---|
| “job two”, “two” | chooses that job and numbers its buttons |
| “open job two”, “read job one”, “save job three”, “quick apply to job two”, “customize job one”, “mark job three as applied” | does it at once, also when a narrow screen keeps the button behind ⋯. “Open” is Open posting, on the employer's page; “read two” is the same as “read job two” |
| “check requirements for job three” | opens the posting here, to read what it asks |
| “show actions”, “hide actions” | numbers everything, or only the jobs again |
| “show numbers”, “hide numbers” | brings the jobs' numbers back, or takes all numbers away; names still work |
| “show available commands”, “help” | lists what you can say |
| “twelve”, “open twelve” | presses what has that number |
| “applications”, “watch two” | presses it by its name; “two” is the second one with that name |
| “down”, “up”, “top”, “panel down” | scrolls |
| “type remote support” | writes into the field you chose; “done” leaves it |
| “back”, “close” | leaves the job you chose; else goes back, or closes what is open |
| “yes”, “no” | answers when it asks first |
| “stop” | turns it off |

## Where the words come from

1. **Any dictation app**, such as Handy or the one in macOS and Windows. It writes into the box at the bottom of the page,
   which keeps the cursor. What arrives in one piece is carried out after a third of a second, so the app does not
   have to press Enter.
2. **The browser itself**, with **Listen**, only where it can turn speech into text on your computer.

## What was weighed

| Way | Decision |
|---|---|
| A box for a dictation app | Built. It works in every browser, and the speech stays with the app you already trust |
| The browser's listening, on the device (`processLocally`) | Built, behind the Listen button. Where the browser cannot do it, the page says so |
| The browser's usual listening | Not used. It can send the sound to the browser's maker, and what people say here stays with them |
| A speech model shipped with the page | Not built: a large download for what dictation apps do already |
| An AI that works out what was meant | Not built. It would need a key, cost money and could press the wrong thing. Numbers are never ambiguous |

## Rules it keeps

- Nothing that was said is saved or sent. `web/voice.ts` and `web/handsfree.ts` make no request.
- What takes something away, approves it or sends it on (delete, clear, sign out, approve, submit, send, “I sent it”) is pressed only after a “yes”.
- Only what is on the screen and could be pressed by hand has a number. With a dialog open, only the dialog has.
- A number lies on nothing. A button without a free place to its left or above it moves over to make room, until the numbers go; where
  even that does not help it has no number, and its name still works.
- A number stays with its job or button while the page is drawn again, and when it is scrolled away and back. Counting starts at
  one again when none of the numbered ones is left on the screen, as in another list, or past 99.

## What it cannot do

- It ends at this page: on the employer's site your dictation app or system voice control takes over.
- A browser may stop a new tab that no finger opened. Then allow pop-ups for the site, or press the link once.
- What your browser has for a page, such as choosing a file, still needs a hand.

## What is tested, and what is not

`scanner/test/voice.test.ts` holds the phrases, and the journeys named #447 and #500 in `scanner/browser/journeys.ts` use the page with
text put in as a dictation app does it. Listening is tested with a stand-in for the browser's own. Not tested yet: a real
microphone, and Handy itself.
