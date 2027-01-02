# AI infrastructure: the page and its evidence

[/ai-infrastructure](https://borderless.cyclebyte.dev/ai-infrastructure) has one section for each AI part of Borderless (#593). This
folder has one log for each section: what was decided, what went wrong and what was measured, written down **while** the work is done.

## Add or change a section

1. Write `web/ai-infrastructure/<anchor>.html`. Copy the closest one. It needs `<section id="<anchor>">`, a status (`tag lv` for running,
   `tag pl` for built but off, or planned), two sentences for everybody, and one `<details class="how">` with three headings whose ids are
   `<anchor>-technical`, `<anchor>-transfer` and `<anchor>-evidence`.
2. Add its line to `web/ai-infrastructure/sections.json`. `scripts/build-web.ts` joins the sections into the page in that order and makes the links at the top.
3. Add the anchor to the list in `scanner/test/ai-infrastructure.test.ts`. **An anchor is for ever once published:** other pages and people link to it.
4. Start `<anchor>.md` here, in the **first** commit of the work, from the template below.

`web/ai-infrastructure.ts` opens the section a link points to. Without JavaScript the page is plain `<details>`.

## Rules

- Every number has a date and a link to where it comes from. What was not measured is written as "not measured". Nothing is worked out afterwards and shown as measured.
- What was staged (a planted fault, a made-up load) is called staged.
- Nothing secret: no keys, addresses of machines, names of people, or ways into the server. `web/security.html` and this page must not disagree.
- The page is a summary. The log here may be longer, and is only ever added to: a mistake gets a new entry that corrects it.

## Template

```markdown
# <Component>: evidence

Section: /ai-infrastructure#<anchor>

## YYYY-MM-DD: <what this is about> (#issue)

- **Decision:** what was chosen, and why.
- **Alternatives:** what else was possible, and what spoke against it.
- **Problem:** what went wrong, as it was seen.
- **Fix:** what changed.
- **Measured:** the numbers, with the command that gives them again, the machine and the size of the data.
- **Lesson:** what to do differently.
```

Leave out the lines that have nothing to say.

## The page itself

### 2027-01-02: first version (#593)

- **Decision:** a file for each section, joined when the site is built. Two people or agents worked on different sections on the same day; one
  long HTML page would have given a conflict with every change.
- **Alternatives:** one HTML file like the other pages (conflicts); sections from Markdown (a converter to maintain, and the page's tables and status marks would need a syntax of their own).
- **Decision:** `<details>` and a few lines of script, not a page for each section. One address to send somebody, and it works without JavaScript.
- **Problem:** the automatic accessibility check failed on a phone with every part open: a table that scrolls sideways could not be reached with the keyboard. **Fix:** such boxes
  take the focus (`tabindex="0"`). With the parts closed, the same check had passed, so the browser test now opens all of them first.
- **Problem:** for the parts built before this page, nobody had kept notes. Their logs say so and use only commits, issues, documents and the public run log.
