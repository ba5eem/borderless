# Baby mode

Use the page by voice when your hands are full, for example with a baby on your arm (issue #447). It was called Hands-free until 1.21.

Turn it on with **☰ More → 🍼 Baby mode**, with **Alt+Shift+V** (**⌥⇧V** on a Mac), or in **Settings** on a phone. **Preferences → Display** can
start it each time Borderless opens, in that browser.

Say a number, or the name on the button. Numbers come in steps, so that the page stays readable (issue #500), and one that is there stays until you hide it:

1. **Each job has one number**, in a gutter of its own to its left. “Save job 3” does it at once. **Each company in a list** has one too, counted
   apart and written C1, C2: “open company two”. The two are on the screen together.
2. **Say a job's number** and it gets a border, and its own buttons are numbered from one. The other jobs keep their numbers, written J1, J3: a number alone is now a
   button, and “job three” is still job 3. “Go back” returns to the jobs.
3. **“Show actions”** numbers everything else you can press. “Hide actions” leaves only the jobs and companies again.

Where there are neither jobs nor companies, as in a form, everything has a number from the start. With companies and no jobs, “two” alone is company 2.

| Say | What happens |
|---|---|
| “open job two”, “open two”, “open up the second job” | opens the posting here, inside Borderless |
| “open employer page”, “open employer page for job two” | opens it on the employer's site, in a new tab |
| “open company two” | opens that company |
| “job two”, “two” | chooses that job and numbers its buttons |
| “read job one”, “save job three”, “quick apply to job two”, “customize job one”, “mark job three as applied” | does it at once, also when a narrow screen keeps the button behind ⋯. “Read two” is the same as “read job two” |
| “check requirements for job three” | opens the posting here, to read what it asks |
| “show actions”, “hide actions” | numbers everything, or only the jobs and companies again |
| “show numbers”, “hide numbers” | brings the jobs' numbers back, or takes all numbers away; names still work |
| “show available commands”, “help” | lists what you can say |
| “twelve”, “open twelve” | presses what has that number |
| “applications”, “watch two” | presses it by its name; “two” is the second one with that name |
| “down”, “up”, “top”, “panel down” | scrolls |
| “type remote support” | writes into the field you chose, after what is there; “done” leaves it |
| “clear”, “replace it with remote”, “undo” | in a field: empties it, writes something else in its place, takes back the last change |
| “back”, “close” | leaves the job you chose; else goes back, or closes what is open |
| “yes”, “no” | answers when it, or the page itself, asks first |
| “baby mode off”, “stop” | turns it off |

What people say around a command is left out: “okay, can you open up job two for me” is “open job two”. Not while you dictate into a field: there,
everything but “done”, “close”, “stop”, “baby mode off” and the words that change the field (“clear”, “replace it with …”, “undo”, each said alone) is
written as you said it. A second phrase goes after the first, in one line as in a longer answer. Only a number or a date takes the place of the one before.

## Where the words come from

1. **Any dictation app**, such as Handy or the one in macOS and Windows. It writes into the box at the bottom of the page,
   which keeps the cursor. What arrives in one piece is carried out after a third of a second, so the app does not
   have to press Enter.
2. **The browser itself**, with **Listen**, only where it can turn speech into text on your computer.
   Where the browser takes hints, as Chrome does, it is told what can be said on the page you see: the commands, the numbers, and the names
   of companies, jobs and buttons. When its first guess is nothing that can be done here, its other guesses are tried, and the bar shows both.
   These hints stay in the browser. In a field it is told only “done”, “clear” and “undo”, and the first guess is written.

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
- What takes something away, approves it or sends it on (delete, clear, sign out, approve, submit, send, “I sent it”) is pressed only after a “yes”,
  and when the browser listens, only if “yes” was its first guess.
- Only what is on the screen and could be pressed by hand has a number. With a dialog open, only the dialog has.
  What lies under the box of Baby mode is not on the screen: it has no number until it is scrolled up, but its name works.
- “Down” and the like scroll what is in front, on a phone the open company and not the list behind it, never further than what was seen above
  the box. Where nothing can move, it says so.
- A number lies on nothing. A button without a free place to its left or above it moves over to make room, until the numbers go; where
  even that does not help it has no number, and its name still works.
- A number stays with its job or button while the page is drawn again, and when it is scrolled away and back. Counting starts at
  one again when none of the numbered ones is left on the screen, as in another list, or past 99.

- The keys stay with the box for what you say, also when a dialog opens by itself. A field you chose with the pointer or Tab keeps them until you
  say something into the box or leave the field: coming back to the window does not take them.

## For who changes a list

The code finds jobs and companies by what the lists say about themselves, not by their classes. A job listing has `data-job`, and its title
`data-job-title` with the title in it. A company in a list has `data-co`, what opens it `data-co-open`, and its name `data-co-name` with the name in it.
The list and the panel that scroll have `data-pane`. A new list with these works by voice; one without them is only buttons with names.

The box is put into the dialog in front, because a browser makes everything outside an open dialog dead, also what it paints above it (measured in Chromium: it takes no focus and no click). Dialogs end above it, so that it covers
nothing of them (`--hf-room` in `web/app.css`). The numbers are
only looked at, so they stay on the page in a layer of their own.

## What it cannot do

- It ends at this page: on the employer's site your dictation app or system voice control takes over.
- A browser may stop a new tab that no finger opened. Then allow pop-ups for the site, or press the link once.
- What your browser has for a page, such as choosing a file, still needs a hand.

## What is tested, and what is not

`scanner/test/voice.test.ts` holds the phrases, and the journeys named #447 and #500 in `scanner/browser/journeys/baby-mode.ts` use the page with
text put in as a dictation app does it. Listening is tested with a stand-in for the browser's own. Not tested yet: a real
microphone, and Handy itself.
