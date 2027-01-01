# Hands-free

Use the page without a mouse or keyboard (issue #447). Turn it on with **☰ More → 🎙 Hands-free**, or in **Settings** on a phone.

Everything you can press gets a number. Say the number, or the name on the button.

| Say | What happens |
|---|---|
| “twelve”, “open twelve” | presses what has that number |
| “read”, “quick apply two” | presses it by its name; “two” is the second one with that name |
| “down”, “up”, “top”, “panel down” | scrolls |
| “type remote support” | writes into the field you chose; “done” leaves it |
| “back”, “close” | goes back; closes what is open |
| “numbers” | hides the numbers, or shows them again |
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
- What takes something away or approves something (delete, clear, sign out, approve, “I sent it”) is pressed only after a “yes”.
- Only what is on the screen and could be pressed by hand has a number. With a dialog open, only the dialog has.

## What it cannot do

- It ends at this page: on the employer's site your dictation app or system voice control takes over.
- A browser may stop a new tab that no finger opened. Then allow pop-ups for the site, or press the link once.
- What your browser has for a page, such as choosing a file, still needs a hand.

## What is tested, and what is not

`scanner/test/voice.test.ts` holds the phrases, and the journeys named #447 in `scanner/browser/journeys.ts` use the page with
text put in as a dictation app does it. Listening is tested with a stand-in for the browser's own. Not tested yet: a real
microphone, and Handy itself.
