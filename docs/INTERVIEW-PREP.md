# Interview prep

**✦ Interview prep** is on every application, and in ✎ Work on it. From the posting and the résumé you sent it makes four lists:

- **What to say**: 4 to 6 things the posting asks for, each with the line of your résumé to build on.
- **What they may probe**: what the posting asks for and your résumé does not show, with an honest answer.
- **What to ask them**: 3 to 5 questions, each tied to something in the posting or in what Borderless knows about the company.
- **What to review**: topics for the interview, most likely first.

Code: `web/interview.ts` (the window), `interviewPrep()` in `web/claude.ts` (the request).

## What is sent

It runs only when you press the button, with your own AI key, and shows the expected cost first. It sends the résumé, the posting, the gaps found by the fit score or by Customize résumé, and dated company facts: stack, culture, size, news titles, titles of other open roles. It goes from your browser to the AI service, not to Borderless.

The résumé is the one linked to the application, or else the one made for that job, or else your main one. You can choose another. Postings that have closed can be pasted.

## Nothing made up

Each point in *What to say* must quote your résumé. Code then looks for that quote in the résumé. One that is not there word for word is marked in red, so you check it before you rely on it. The company questions rest on facts that may be old, and the page says so.

## Kept

The newest 60 are kept in this browser with a fingerprint of the résumé, so opening one again costs nothing. If the résumé has changed, it says so. Copy and Download give Markdown.

It has been tested with stand-in answers, not yet with a real key.
