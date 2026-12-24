/**
 * Whether an instruction in a generated claim keeps who it is addressed to and when it applies.
 *
 * The topic overlap in claim support accepts half of a claim's words, so "escalate to the nurse"
 * passed against "escalate to the treating doctor", and "urgent review only with seizures" passed
 * against "urgent review with tremor, confusion or seizures". These checks only ever refuse a claim;
 * nothing here can make one supported.
 */

const rolePatterns: Array<[role: string, pattern: string]> = [
  // One role here: guidelines use "consultant", "psychiatrist" and "consultant psychiatrist" for the same person.
  ["consultant", "consultants?(?!\\s+(?:[a-z]+ologist|pharmacist|physician|nurse))|psychiatrists?"],
  ["registrar", "registrars?"],
  ["doctor", "doctors?|medical\\s+(?:officers?|practitioners?)|physicians?|RMOs?|DMOs?"],
  ["gp", "GPs?|general\\s+practitioners?"],
  ["nurse", "nurses?|nursing(?:\\s+(?:staff|team))?|midwi(?:fe|ves)"],
  ["pharmacist", "pharmacists?|pharmacy"],
  ["social work", "social\\s+work(?:ers?)?"],
  ["case manager", "case\\s+managers?|care\\s+co-?ordinators?"],
  ["coordinator", "(?:shift|ward|bed)\\s+co-?ordinators?"],
  ["emergency team", "medical\\s+emergency\\s+teams?|MET(?:\\s+call)?|code\\s+blue"],
  ["team", "(?:treating|treatment|community|mental\\s+health)\\s+teams?"],
  ["ambulance", "ambulances?|paramedics?"],
  ["police", "police"],
  ["security", "security"],
  ["family", "famil(?:y|ies)|carers?|next\\s+of\\s+kin|guardians?"],
];
const specialty =
  "(?:cardi|ha?emat|neur|nephr|endocrin|gastroenter|hepat|immun|onc|toxic|gyna?ec|dermat|ophthalm|psych|ur)olog(?:y|ists?)";
// Abbreviations stay case-sensitive ("met", "gps"); every other role name does not.
const abbreviation = /^[A-Z]{2,}/;
const anyCase = (pattern: string) =>
  pattern.replace(/\\.|[a-z]/g, (part) => (part.length > 1 ? part : `[${part}${part.toUpperCase()}]`));
const roleSource = rolePatterns
  .map(([, pattern]) => abbreviationSafe(pattern))
  .concat(anyCase(specialty))
  .join("|");

function abbreviationSafe(pattern: string) {
  return pattern
    .split(/\|(?![^()]*\))/)
    .map((part) => (abbreviation.test(part) ? part : anyCase(part.replace(/\[a-z\]/g, "\\w"))))
    .join("|");
}

function roleName(text: string) {
  for (const [role, pattern] of rolePatterns) {
    if (new RegExp(`^(?:${pattern})$`, "i").test(text)) return role;
  }
  return text
    .toLowerCase()
    .replace(/olog(?:y|ists?)$/, "ology")
    .replace("haemat", "hemat")
    .replace("gynaec", "gynec");
}

const rolePattern = new RegExp(String.raw`\b(?:${roleSource})\b`, "g");
const rolesIn = (text: string) => [...text.matchAll(rolePattern)].map((match) => roleName(match[0]));

const phrase = String.raw`[^.;:!?\n]`;
const handoverVerb = String.raw`(?:escalat|refer|transfer|report|hand(?:ed|ing)?\s*-?over|discuss|liais|send|sent|direct|speak|talk)[a-z]*`;
const contactVerb = String.raw`(?:notif|inform|contact|call|phon|pag(?=e|ing)|alert|consult(?!ant|ation)|advis|tell|told|ask|let(?=\s)|mak(?=e\s|ing\s))[a-z]*`;
const contacted = String.raw`(?:notified|informed|contacted|called|phoned|paged|alerted|consulted|advised|told|asked|made\s+aware)`;
const recipientPhrases = [
  new RegExp(String.raw`\b${handoverVerb}\b${phrase}{0,160}?\b(?:to|with)\s+(${phrase}{0,80})`, "gi"),
  new RegExp(String.raw`\b(?:advice|input|guidance|review|approval)\s+from\s+(${phrase}{0,80})`, "gi"),
  new RegExp(String.raw`\b${contactVerb}\s+(${phrase}{0,80})`, "gi"),
];
const passiveRecipient = new RegExp(
  String.raw`(${phrase}{0,60})\b(?:is|are|was|were|be|been|being|gets?)\s+(?:[a-z]+ly\s+)?${contacted}\b`,
  "gi",
);
// The recipient list ends where the actor, condition, purpose or next instruction starts.
const recipientEnd =
  /(?:^|\s)(?:by|if|when|whenever|for|who|which|where|unless|because|so|before|after|within|regardless|irrespective|about|(?:and|then)\s+(?:the\s+)?(?:[a-z]+\s+){0,3}?(?:should|must|will|is|are|document|record|review|arrange|consider|monitor))\b|,\s*(?:if|when|who|and\s+(?:document|record))/i;
// The person who does something is not the person told: "escalated to the doctor by the nurse".
const actorPhrase = new RegExp(String.raw`\bby\s+(?:(?:the|an?|their|your|either)\s+)?(${phrase}{0,60})`, "gi");
const beforeEnd = (value: string) => {
  const end = value.search(recipientEnd);
  return end < 0 ? value : value.slice(0, end);
};

function recipients(text: string) {
  const found = new Set<string>();
  for (const pattern of recipientPhrases) {
    for (const match of text.matchAll(pattern)) for (const role of rolesIn(beforeEnd(match[1]))) found.add(role);
  }
  for (const match of text.matchAll(passiveRecipient)) {
    // "The nurse must ensure the doctor is notified": only the last-named party is told.
    const clause = match[1]
      .split(/\b(?:ensur\w*|that|by|and\s+the|must|should)\s+(?=\S)/i)
      .filter((part) => rolesIn(part).length);
    for (const role of rolesIn(clause.at(-1) ?? "")) found.add(role);
  }
  return found;
}

function actors(text: string) {
  return new Set([...text.matchAll(actorPhrase)].flatMap((match) => rolesIn(beforeEnd(match[1]))));
}

const restriction = /\b(?:only|solely|exclusively|just\s+(?:for|with|if|when|in))\b/i;
const sourceRestriction =
  /\b(?:only|just|solely|exclusively|unless|except|restricted|limited|reserved|must\s+not|do\s+not|not\s+(?:be\s+)?(?:given|used|required|needed|indicated|recommended))\b/i;

// Words after "for/with/if" that name the purpose, the person or the timing rather than the reason to act.
const notAReason = new Set(
  (
    "review reviews assessment management treatment advice further safety patient patients consumer consumers person people clinical medical urgent immediate care investigation evaluation admission transfer support " +
    "any all this that these those their they have has with from only other when where which there been being either both and signs symptoms sign symptom " +
    "develop develops developed occur occurs occurred present presents presenting experiencing experience become becomes appear appears seen noted suspected observed reported identified detected found arise arises concerned worried " +
    "minute minutes hour hours days week weeks month months year years after before during following until least more than safe able possible available appropriate necessary needed required unsure doubt each every then once twice three four five seven eight twelve"
  ).split(" "),
);
const reasonPhrase = new RegExp(
  String.raw`\b(?:(?:urgent(?:ly)?|immediate(?:ly)?|emergency|escalat(?:e|ed|ion))\b${phrase}{0,80}?|(?:needed|required|indicated|recommended|warranted|advised|necessary)(?:\s+(?:only|urgently|immediately))?\s+)\b(?:for|with|if|when)\s+(${phrase}+)`,
  "gi",
);
const contactCondition = new RegExp(String.raw`\b${contactVerb}\b${phrase}{0,80}?\b(?:if|when)\s+(${phrase}+)`, "gi");

const synonyms: Record<string, string> = {
  febril: "fever",
  pyrex: "fever",
  fit: "seizur",
  convuls: "seizur",
  manic: "mania",
};
const ending = /(?:iness|ness|ities|itie|ity|ions?|ive|ings?|ies|ie|ied|ia|ic|al|ed|es|s|e|y)$/;
/** "drowsy" and "drowsiness", "hypotensive" and "hypotension" are one condition; "hypertension" is another. */
function stem(word: string) {
  let root = word.replace(/([^s])s$/, "$1").replace(/^([a-z]{3})ing$/, "$1e");
  for (
    let shorter = root.replace(ending, "");
    shorter !== root && shorter.length >= 4;
    shorter = root.replace(ending, "")
  ) {
    root = shorter;
  }
  return synonyms[root] ?? root;
}
const longWords = (text: string) => text.toLowerCase().match(/\b(?:[a-z]{4,}|fits)\b/g) ?? [];

function reasons(claim: string) {
  const words = new Set<string>();
  for (const pattern of [reasonPhrase, contactCondition]) {
    for (const match of claim.matchAll(pattern)) {
      for (const word of longWords(match[1])) if (!notAReason.has(word)) words.add(stem(word));
    }
  }
  return words;
}

// The words after are only looked at, not consumed, so "before X and after Y" yields both.
const order =
  /\b((?:before|after)\s*(?:and|or|\/)\s*(?:before|after)|(?<!(?:before|after)\s*(?:and|or|\/)\s*)(?:before|prior\s+to|after|following))\s+(?=((?:[a-z]+\s+){0,4}[a-z]+))/gi;
const orderFiller = /^(?:the|an?|each|any|every|giving|taking|usual|their|its|this|that)$/;
// These tell two events apart ("the evening dose", "the morning dose") but name none alone.
const orderQualifier = /^(?:last|next|first|previous|morning|evening|night|daily)$/;
type OrderedEvent = { before: boolean; after: boolean; words: string[] };
function orderedEvents(text: string): OrderedEvent[] {
  return [...text.matchAll(order)].map((match) => ({
    before: /before|prior/i.test(match[1]),
    after: /after|following/i.test(match[1]),
    words: match[2]
      .toLowerCase()
      .split(/\s+(?:and|or|if|when|then|unless|before|after|to|in|for|with)\b/)[0]
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !orderFiller.test(word))
      .map((word) => (orderQualifier.test(word) ? word : stem(word))),
  }));
}
/** The source times the action by this event, but never on a side the claim gives. */
function reversesOrder(claimed: OrderedEvent, source: OrderedEvent[]) {
  const common = (event: OrderedEvent) => event.words.filter((word) => claimed.words.includes(word));
  const shared = source.filter((event) => common(event).some((word) => !orderQualifier.test(word)));
  if (shared.length === 0) return false;
  // Judge by the source event that fits best, so the evening dose isn't read as the morning one.
  const best = Math.max(...shared.map((event) => common(event).length));
  // A later bare mention is the same event only for a first dose ("before the first dose and an hour after
  // the dose"). Beside "the morning dose", a bare "the dose" is the one before it.
  const bareCounts = claimed.words.includes("first");
  const same = shared.filter(
    (event) =>
      common(event).length === best || (bareCounts && event.words.every((word) => claimed.words.includes(word))),
  );
  return (
    (claimed.before && !same.some((event) => event.before)) || (claimed.after && !same.some((event) => event.after))
  );
}

const missingFrom = (wanted: Set<string>, allowed: Set<string>) => [...wanted].some((item) => !allowed.has(item));

/** True when the claim names a person, a restriction, a reason or an order that its source does not. */
export function altersInstruction(claim: string, evidence: string, adjacent = "") {
  const sourceRoles = new Set(rolesIn(evidence));
  const nearbyRoles = new Set([...sourceRoles, ...rolesIn(adjacent)]);
  const told = recipients(claim);
  if (told.size > 0) {
    const toldBySource = recipients(evidence);
    if (missingFrom(told, toldBySource.size > 0 ? toldBySource : nearbyRoles)) return true;
  }
  if (missingFrom(actors(claim), nearbyRoles)) return true;
  // Someone else is named where the source names a person, whatever the verb.
  if (sourceRoles.size > 0 && missingFrom(new Set(rolesIn(claim)), nearbyRoles)) return true;
  if (restriction.test(claim) && !sourceRestriction.test(evidence)) return true;
  if (missingFrom(reasons(claim), new Set(longWords(`${evidence} ${adjacent}`).map(stem)))) return true;
  const sourceOrder = orderedEvents(evidence);
  return orderedEvents(claim).some((event) => reversesOrder(event, sourceOrder));
}
