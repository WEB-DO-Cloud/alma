/** Linear scans for scripted journey prompts. Same matches as the old regular expressions. */

export function parseRoutine(prompt: string) {
  const bot = textBetween(prompt, "schedule bot ", " routine ");
  const name = bot ? textBetween(prompt, " routine ", " every ") : undefined;
  const every = name ? textBetween(prompt, " every ", " ") : undefined;
  if (!bot || !name || !every || !/^\d+$/.test(every)) return undefined;
  const lower = prompt.toLowerCase();
  const unit = (["minutes", "hours", "days"] as const).find((value) =>
    lower.includes(` ${every} ${value} saying `),
  );
  const saying = unit ? textAfterUntilBreak(prompt, ` ${unit} saying `) : undefined;
  if (!unit || !saying) return undefined;
  return { bot_id: bot, name, every: Number(every), unit, prompt: saying };
}

export function parseInstructionRewrite(prompt: string) {
  const headed = textBetween(prompt, "rewrite the instructions of bot ", " at version ");
  const botId = headed ?? textBetween(prompt, "rewrite the instructions of bot ", " to ");
  if (!botId) return undefined;
  const version = headed ? textBetween(prompt, " at version ", " to ") : undefined;
  const instructions = textAfterUntilBreak(prompt, " to ");
  return instructions ? { botId, version, instructions } : undefined;
}

export function splitAndThen(value: string): string[] {
  const parts: string[] = [];
  let rest = value;
  while (true) {
    const at = rest.toLowerCase().indexOf(" and then to ");
    if (at < 0) {
      parts.push(rest);
      return parts;
    }
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + " and then to ".length);
  }
}

export function parseSavePage(
  words: string,
): { json: string; say: string | undefined } | undefined {
  let text = words.trim();
  if (text.startsWith("@")) {
    let i = 1;
    while (i < text.length && !isSpace(text.charCodeAt(i))) i += 1;
    if (i === 1 || i >= text.length) return undefined;
    while (i < text.length && isSpace(text.charCodeAt(i))) i += 1;
    text = text.slice(i);
  }
  const prefix = "call save_page with ";
  if (!text.startsWith(prefix)) return undefined;
  const rest = text.slice(prefix.length);
  const marker = "\nthen say ";
  const at = rest.indexOf(marker);
  if (at >= 0) {
    const json = rest.slice(0, at);
    const say = rest.slice(at + marker.length);
    if (!json || !say) return undefined;
    return { json, say };
  }
  return rest ? { json: rest, say: undefined } : undefined;
}

export function trailingAfterPhrase(prompt: string, phrase: string): string | undefined {
  const lower = prompt.toLowerCase();
  const needle = phrase.toLowerCase();
  let from = 0;
  let start = -1;
  while (from < lower.length) {
    const at = lower.indexOf(needle, from);
    if (at < 0) break;
    const after = at + needle.length;
    if (after < prompt.length && isSpace(prompt.charCodeAt(after))) start = after;
    from = at + 1;
  }
  if (start < 0) return undefined;
  const rest = prompt.slice(start).trim();
  return rest || undefined;
}

export function textAfterUntilBreak(prompt: string, start: string): string | undefined {
  const lower = prompt.toLowerCase();
  const at = lower.indexOf(start.toLowerCase());
  if (at < 0) return undefined;
  let i = at + start.length;
  const from = i;
  while (i < prompt.length && prompt[i] !== "\n" && prompt[i] !== "<" && prompt[i] !== "&") i += 1;
  const text = prompt.slice(from, i);
  return text ? text : undefined;
}

export function textBetween(prompt: string, start: string, end: string): string | undefined {
  const lower = prompt.toLowerCase();
  const from = lower.indexOf(start.toLowerCase());
  if (from < 0) return undefined;
  const body = from + start.length;
  const to = lower.indexOf(end.toLowerCase(), body);
  if (to < 0) return undefined;
  const mid = prompt.slice(body, to).trim();
  return mid || undefined;
}

export function parseTypeInNewDocument(prompt: string): { text: string; app: string } | undefined {
  const lower = prompt.toLowerCase();
  const at = lower.indexOf('type "');
  if (at < 0) return undefined;
  const quoteStart = at + 'type "'.length;
  const quoteEnd = prompt.indexOf('"', quoteStart);
  if (quoteEnd <= quoteStart) return undefined;
  const app = textBetween(prompt.slice(quoteEnd + 1), " in a new ", " document on my computer");
  return app ? { text: prompt.slice(quoteStart, quoteEnd), app } : undefined;
}

export function namedBotMessage(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  let from = 0;
  while (from < lower.length) {
    const at = lower.indexOf("named", from);
    if (at < 0) return undefined;
    let i = at + 5;
    if (i >= prompt.length || !isSpace(prompt.charCodeAt(i))) {
      from = at + 1;
      continue;
    }
    while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
    const nameStart = i;
    if (i >= prompt.length || !isNameChar(prompt.charCodeAt(i), true)) {
      from = at + 1;
      continue;
    }
    i += 1;
    while (i < prompt.length && i - nameStart < 40 && isNameChar(prompt.charCodeAt(i), false))
      i += 1;
    if (i >= prompt.length || !isSpace(prompt.charCodeAt(i))) {
      from = at + 1;
      continue;
    }
    while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
    const rest = lower.slice(i);
    let skip = 0;
    if (rest.startsWith("saying")) skip = 6;
    else if (rest.startsWith("with")) skip = 4;
    else if (prompt[i] === ":") skip = 1;
    if (!skip) {
      from = at + 1;
      continue;
    }
    i += skip;
    while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
    const message = prompt.slice(i).trim();
    return message || undefined;
  }
  return undefined;
}

export function stripBackgroundPhrase(prompt: string): string {
  const lower = prompt.toLowerCase();
  const at = lower.indexOf("in the background");
  if (at < 0) return prompt.trim();
  let start = at;
  while (start > 0 && isSpace(prompt.charCodeAt(start - 1))) start -= 1;
  return (prompt.slice(0, start) + prompt.slice(at + "in the background".length)).trim();
}

export function saidTail(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  let found = -1;
  let skip = 0;
  for (let i = 0; i < lower.length; i++) {
    if (lower.startsWith("says", i) && i + 4 < prompt.length && isSpace(prompt.charCodeAt(i + 4))) {
      found = i;
      skip = 4;
    } else if (
      lower.startsWith("say", i) &&
      (i + 3 === prompt.length || !isLetter(lower.charCodeAt(i + 3))) &&
      i + 3 < prompt.length &&
      isSpace(prompt.charCodeAt(i + 3))
    ) {
      found = i;
      skip = 3;
    }
  }
  if (found < 0) return undefined;
  let i = found + skip;
  while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
  const rest = prompt.slice(i);
  return rest ? trimTrailingDots(rest) : undefined;
}

export function contentAfterWithOrContent(
  prompt: string,
): { header: string; content: string } | undefined {
  const labeled = trailingAfterLabel(prompt, "with:") ?? trailingAfterLabel(prompt, "content:");
  if (labeled) return labeled;
  return trailingAfterWord(prompt, "with");
}

export function parseHelperResult(
  prompt: string,
): { status: "completed" | "failed"; text: string } | undefined {
  const open = '<helper_result from="';
  const start = prompt.indexOf(open);
  if (start < 0) return undefined;
  const fromEnd = prompt.indexOf('"', start + open.length);
  if (fromEnd < 0) return undefined;
  const statusPrefix = ' status="';
  if (!prompt.startsWith(statusPrefix, fromEnd + 1)) return undefined;
  const statusStart = fromEnd + 1 + statusPrefix.length;
  const statusEnd = prompt.indexOf('"', statusStart);
  if (statusEnd < 0) return undefined;
  const status = prompt.slice(statusStart, statusEnd);
  if (status !== "completed" && status !== "failed") return undefined;
  if (!prompt.startsWith(">\n", statusEnd + 1)) return undefined;
  const bodyStart = statusEnd + 3;
  const close = "\n</helper_result>";
  const bodyEnd = prompt.indexOf(close, bodyStart);
  if (bodyEnd < 0) return undefined;
  return { status, text: prompt.slice(bodyStart, bodyEnd) };
}

export function parseBotMessage(prompt: string): { from: string; text: string } | undefined {
  const open = '<bot_message from="';
  const start = prompt.indexOf(open);
  if (start < 0) return undefined;
  const fromEnd = prompt.indexOf('"', start + open.length);
  if (fromEnd < 0 || !prompt.startsWith(">\n", fromEnd + 1)) return undefined;
  const bodyStart = fromEnd + 3;
  const close = "\n</bot_message>";
  const bodyEnd = prompt.indexOf(close, bodyStart);
  if (bodyEnd < 0) return undefined;
  return {
    from: prompt.slice(start + open.length, fromEnd),
    text: prompt.slice(bodyStart, bodyEnd),
  };
}

export function namedToken(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  let from = 0;
  while (from < lower.length) {
    const at = lower.indexOf("named", from);
    if (at < 0) return undefined;
    let i = at + 5;
    if (i >= prompt.length || !isSpace(prompt.charCodeAt(i))) {
      from = at + 1;
      continue;
    }
    while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
    if (i >= prompt.length || !isNameChar(prompt.charCodeAt(i), true)) {
      from = at + 1;
      continue;
    }
    const start = i;
    i += 1;
    while (i < prompt.length && i - start < 40 && isNameChar(prompt.charCodeAt(i), false)) i += 1;
    return prompt.slice(start, i);
  }
  return undefined;
}

export function namedSpaceTitle(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  const named = lower.indexOf("space named ");
  const called = lower.indexOf("space called ");
  const at = named >= 0 && (called < 0 || named < called) ? named : called;
  if (at < 0) return undefined;
  let i = at + (at === named ? "space named ".length : "space called ".length);
  if (prompt[i] === '"' || prompt[i] === "“") i += 1;
  const start = i;
  while (
    i < prompt.length &&
    i - start < 60 &&
    prompt[i] !== '"' &&
    prompt[i] !== "”" &&
    prompt[i] !== "\n"
  ) {
    i += 1;
  }
  if (i === start) return undefined;
  return trimClosingPunctuation(prompt.slice(start, i)).trim() || undefined;
}

export function trimClosingPunctuation(value: string): string {
  let end = value.length;
  while (end > 0) {
    const code = value.charCodeAt(end - 1);
    if (code !== 46 && code !== 33 && code !== 63) break;
    end -= 1;
  }
  return value.slice(0, end);
}

export function splitAnd(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < value.length; ) {
    if (value[i] === ",") {
      parts.push(current);
      current = "";
      i += 1;
      while (i < value.length && isSpace(value.charCodeAt(i))) i += 1;
      continue;
    }
    if (
      isSpace(value.charCodeAt(i)) &&
      value.slice(i).trimStart().toLowerCase().startsWith("and ")
    ) {
      parts.push(current);
      current = "";
      i += value.slice(i).length - value.slice(i).trimStart().length + 4;
      while (i < value.length && isSpace(value.charCodeAt(i))) i += 1;
      continue;
    }
    current += value[i];
    i += 1;
  }
  parts.push(current);
  return parts;
}

function trailingAfterLabel(
  prompt: string,
  label: string,
): { header: string; content: string } | undefined {
  const lower = prompt.toLowerCase();
  const at = lower.lastIndexOf(label);
  if (at < 0) return undefined;
  if (at > 0 && isNameChar(prompt.charCodeAt(at - 1), false)) return undefined;
  let i = at + label.length;
  if (i >= prompt.length || !isSpace(prompt.charCodeAt(i))) return undefined;
  while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
  const content = prompt.slice(i);
  return content ? { header: prompt.slice(0, at), content } : undefined;
}

function trailingAfterWord(
  prompt: string,
  word: string,
): { header: string; content: string } | undefined {
  const lower = prompt.toLowerCase();
  let from = 0;
  let found = -1;
  while (from < lower.length) {
    const at = lower.indexOf(word, from);
    if (at < 0) break;
    const beforeOk = at === 0 || !isNameChar(prompt.charCodeAt(at - 1), false);
    const after = at + word.length;
    if (beforeOk && after < prompt.length && isSpace(prompt.charCodeAt(after))) found = at;
    from = at + 1;
  }
  if (found < 0) return undefined;
  let i = found + word.length;
  while (i < prompt.length && isSpace(prompt.charCodeAt(i))) i += 1;
  const content = prompt.slice(i);
  return content ? { header: prompt.slice(0, found), content } : undefined;
}

function trimTrailingDots(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 46) end -= 1;
  return value.slice(0, end);
}

function isSpace(code: number): boolean {
  return code === 9 || code === 10 || code === 11 || code === 12 || code === 13 || code === 32;
}

function isLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isNameChar(code: number, first: boolean): boolean {
  if (isLetter(code) || (code >= 48 && code <= 57)) return true;
  return !first && (code === 95 || code === 45);
}
