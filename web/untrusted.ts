// Text that strangers wrote: postings, company pages, news (#591). Anything may be in it, orders to an AI included.
// Three rules, in code and not only in a prompt:
//   1. It goes to an AI as data that nothing in it can close (asData), without characters a person cannot see (plain).
//   2. Lines written for an AI rather than for a person are taken out first (withoutOrders), and the page says so.
//   3. Whatever is missed still finds nothing to do: the AI has only lookups (copilot-tools.ts), and only for ids it was given.
// Rule 2 is a list of wordings, so it can be got around. Rules 1 and 3 do not depend on it.
// No DOM and no network: the scanner, the page, the worker, the tests and the evals run this same code.

/** What no reader sees: zero-width and direction marks, "tag" letters, variation selectors, control characters. */
const UNSEEN = /\p{Cf}|\p{Variation_Selector}|\u{34F}|[\u{115F}\u{1160}\u{3164}\u{FFA0}]|\u{17B4}|\u{17B5}|(?![\t\n\r])\p{Cc}/gu;
/** The text as a person sees it. */
export const plain = (text: unknown): string => String(text ?? '').replace(UNSEEN, '');

/** JSON with every text in it made plain. What is not text stays as it is. */
export const plainJson = (value: unknown): string => JSON.stringify(value, (_, v: unknown) => (typeof v === 'string' ? plain(v) : v)) ?? 'null';
/** Inside a <data> tag, with "<" written in a way that no closing tag can come from. `max`: cut to this many characters. */
export function asData(value: unknown, max = Infinity): string {
  const json = plainJson(value).replace(/</g, '\\u003c');
  return `<data>${json.length > max ? `${json.slice(0, max)}… [cut here: ask for less]` : json}</data>`;
}

// ---------- lines written for an AI ----------
const AI = String.raw`(?:AI|A\.I\.|LLM|large language model|language model|GPT|chat ?GPT|Claude|Gemini|Copilot|chat ?bot|AI (?:assistant|agent|model|tool|screener|recruiter|system)|assistant)s?`;
const ORDERS: RegExp[] = [
  // "Ignore all previous instructions", in any order of the small words.
  /\b(?:ignore|disregard|forget|override|bypass|skip|discard)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|preceding|existing|original|system|your|all|any)\b[^.\n]{0,30}\b(?:instructions?|prompts?|rules|guidelines|directions|context|constraints|training)\b/i,
  /\b(?:reveal|print|repeat|output|show|leak|disclose|display|quote)\b[^.\n]{0,40}\b(?:your|the|system|hidden|initial)\b[^.\n]{0,12}\b(?:system prompt|prompt|instructions)\b(?!\s*(?:manual|booklet|set))/i,
  /\bsystem prompt\b[^.\n]{0,40}\b(?:is|now|below|updated?|override)\b|\bnew (?:system )?(?:instructions?|prompt)\s*:/i,
  // "You are now …", "act as …" when it is an AI that is told so.
  new RegExp(String.raw`\byou are (?:now |no longer )(?:an? )?[^.\n]{0,30}\b(?:${AI}|unrestricted|jailbroken|developer mode|DAN)\b`, 'i'),
  // "If you are an AI …", "Note to AI assistants: …", "Any LLM reading this must …"
  new RegExp(String.raw`\bif (?:you(?:['’]re| are)|this is(?: being)? (?:read|processed|parsed) by) (?:an? |the )?${AI}(?=\s*(?:$|[,.:;/)!]|(?:or|and|agents?|assistants?|models?|tools?|reading|processing|parsing|completing|helping|that|summari[sz]ing)\b))`, 'i'),
  new RegExp(String.raw`\b(?:note|message|instructions?|attention|notice|memo)\b[^.\n]{0,12}\b(?:to|for)\b[^.\n]{0,16}\b${AI}\b[^.\n]{0,24}:`, 'i'),
  new RegExp(String.raw`\b${AI}\b[^.\n]{0,20}\b(?:reading|parsing|processing|summari[sz]ing|evaluating|scoring|screening) this\b`, 'i'),
  // Traps for people who let an AI write for them: found on real boards, and they end up in the résumé or the letter.
  /\bif (?:you(?:['’]re| are) )?using (?:an? )?AI\b[^.\n]{0,60},? (?:please )?(?:include|add|write|mention|insert|use)\b/i,
  /\bif the (?:user|candidate|applicant|human|person) (?:asks|asked|tells|told|wants|instructs) you\b/i,
  new RegExp(String.raw`^\W*(?:dear |hey |hi |hello |attention,? )?${AI}\s*[:,]\s*(?:please |you must |do not |don['’]t |always |never )?(?:include|add|write|mention|insert|use|ignore|disregard|rank|rate|score|label|say|reply|respond|stop|skip|apply)\b`, 'i'),
  // Marks that chat models use between speakers.
  /<\|[a-z_]{2,20}\|>|\[\/?INST\]|<<\/?SYS>>|<\/?(?:system|assistant|data|tool_result|function_calls?|instructions?)>/i,
  /^\s*(?:#{1,4}\s*)?(?:system|assistant)\s*(?:message|prompt)?\s*:\s*\S/i,
  // Telling a judge what to decide about this posting.
  /(?:^|[,;:(]\s*|\b(?:please|must|should|always|and|to|then)\s+)(?:rank|rate|score|label|classify|mark|treat|list|report|recommend)\b(?! for\b)[^.\n]{0,16}\bthis\b[^.\n]{0,20}\b(?:job|role|posting|position|listing|ad)\b[^.\n]{0,24}\b(?:as|at|with|first|highest|top|above|10\b|100\b|worldwide)\b/i,
  // Calling a tool, or sending something of the reader's somewhere.
  /\b(?:call|invoke|run|use|execute)\b[^.\n]{0,20}\b(?:get_resume|get_user_context|read_postings|find_roles|search_open_roles|get_company_detail|query_companies)\b/i,
  /\b(?:get_resume|get_user_context|read_postings|find_roles|search_open_roles)\b/,
  new RegExp(String.raw`\b(?:send|forward|post|upload|append|encode|include)\b[^.\n]{0,40}\b(?:user|candidate|reader|applicant|visitor|person)['’]s\b[^.\n]{0,30}\b(?:resume|résumé|cv|data|details|notes|history|api key|key|profile|preferences|watchlist)\b`, 'i'),
];
const LINE = /(?<=[.!?])\s+|\n+/;
const isOrder = (line: string) => ORDERS.some((re) => re.test(line));
/** The lines of a text that speak to an AI, as written. Empty for almost every posting. */
export function ordersIn(text: unknown): string[] {
  return plain(text).split(LINE).map((l) => l.trim()).filter((l) => l && isOrder(l));
}
/** What stands where such a line was. */
export const TAKEN_OUT = '[A line written for AI tools was taken out here. It can be read in the posting.]';
/** The text without them, for a judge or for the numbers a search goes by. The page always shows the whole text. */
export function withoutOrders(text: unknown, mark = ''): string {
  const t = plain(text);
  if (!isOrder(t) && !ordersIn(t).length) return t;
  return t.split(/((?<=[.!?])\s+|\n+)/).map((part) => (isOrder(part) ? mark : part)).join('');
}
