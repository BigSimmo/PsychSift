/**
 * Whether an instruction in a generated claim keeps who it is addressed to and when it applies.
 *
 * The topic overlap in claim support accepts half of a claim's words, so "escalate to the nurse"
 * passed against "escalate to the treating doctor", and "urgent review only with seizures" passed
 * against "urgent review with tremor, confusion or seizures". These checks only ever refuse a claim;
 * nothing here can make one supported.
 */

const rolePatterns: Array<[role: string, pattern: string]> = [
  ["consultant", "consultants?"],
  ["psychiatrist", "psychiatrists?"],
  ["registrar", "registrars?"],
  ["doctor", "doctors?|medical\\s+(?:officers?|practitioners?)|physicians?|RMOs?|DMOs?"],
  ["gp", "GPs?|general\\s+practitioners?"],
  ["nurse", "nurses?|nursing(?:\\s+(?:staff|team))?|midwi(?:fe|ves)"],
  ["pharmacist", "pharmacists?|pharmacy"],
  ["psychologist", "psychologists?"],
  ["social worker", "social\\s+workers?"],
  ["case manager", "case\\s+managers?|care\\s+co-?ordinators?"],
  ["coordinator", "(?:shift|ward|bed)\\s+co-?ordinators?"],
  ["emergency team", "medical\\s+emergency\\s+teams?|MET(?:\\s+call)?|code\\s+blue"],
  ["ambulance", "ambulances?|paramedics?"],
  ["police", "police"],
  ["family", "famil(?:y|ies)|carers?|next\\s+of\\s+kin|guardians?"],
];
// Abbreviations stay case-sensitive ("met", "gps"); every other role name does not.
const abbreviation = /^[A-Z]{2,}/;
const roleSource = rolePatterns
  .map(([, pattern]) =>
    pattern
      .split("|")
      .map((part) => (abbreviation.test(part) ? part : anyCase(part)))
      .join("|"),
  )
  .concat(String.raw`(?!(?:psych)ologist)[A-Za-z]+(?:ologist|iatrician|etrician)s?`)
  .join("|");

function anyCase(pattern: string) {
  return pattern.replace(/\\.|[a-z]/g, (part) => (part.length > 1 ? part : `[${part}${part.toUpperCase()}]`));
}

function roleName(text: string) {
  for (const [role, pattern] of rolePatterns) if (new RegExp(`^(?:${pattern})$`, "i").test(text)) return role;
  return text.toLowerCase().replace(/s$/, "");
}

const rolePattern = new RegExp(String.raw`\b(?:${roleSource})\b`, "g");
const rolesIn = (text: string) => [...text.matchAll(rolePattern)].map((match) => roleName(match[0]));

const handoverVerb = String.raw`(?:[Ee]scalat|[Rr]efer|[Tt]ransfer|[Rr]eport|[Hh]and(?:ed|ing)?\s*-?over|[Dd]iscuss|[Ll]iais)[a-z]*`;
const contactVerb = String.raw`(?:[Nn]otif|[Ii]nform|[Cc]ontact|[Cc]all|[Pp]hon|[Pp]ag(?=e|ing)|[Aa]lert|[Cc]onsult(?!ant)|[Aa]dvis)[a-z]*`;
const phrase = String.raw`[^.;:!?\n]`;
// Who receives the instruction: "escalate … to/with X", "notify X", "X should be notified".
const recipientPhrases = [
  new RegExp(
    String.raw`\b${handoverVerb}\b${phrase}{0,160}?\b(?:to|with)\s+((?:the|an?|their|your|on|[a-z'-]+)\b${phrase}{0,80})`,
    "g",
  ),
  new RegExp(String.raw`\b${contactVerb}\s+(${phrase}{0,80})`, "g"),
];
const passiveRecipient = new RegExp(
  String.raw`(${phrase}{0,60})\b(?:should|must|is\s+to|are\s+to|needs?\s+to|is|are)\s+(?:[a-z]+ly\s+)?be\s+(?:[a-z]+ly\s+)?${contactVerb}\b`,
  "g",
);
// The recipient list ends where the condition, purpose or next instruction starts.
const recipientEnd =
  /\s(?:if|when|whenever|for|who|which|where|unless|because|so|before|after|within|regardless|irrespective|(?:and|then)\s+(?:the\s+)?(?:[a-z]+\s+){0,3}?(?:should|must|will|is|are|document|record|review|arrange|consider|monitor))\b|,\s*(?:if|when|who|and\s+(?:document|record))/i;

function recipients(text: string) {
  const found = new Set<string>();
  const add = (value: string) => {
    const end = value.search(recipientEnd);
    for (const role of rolesIn(end < 0 ? value : value.slice(0, end))) found.add(role);
  };
  for (const pattern of recipientPhrases) for (const match of text.matchAll(pattern)) add(match[1]);
  for (const match of text.matchAll(passiveRecipient)) for (const role of rolesIn(match[1])) found.add(role);
  return found;
}

const restriction = /\b(?:only|solely|exclusively)\b/i;
const sourceRestriction =
  /\b(?:only|solely|exclusively|unless|except|restricted|limited|reserved|must\s+not|do\s+not|not\s+(?:be\s+)?(?:given|used|required|needed|indicated|recommended))\b/i;

// Words after "for/with/if" that name the purpose or the person rather than the reason to act.
const notAReason = new Set(
  "review reviews assessment management treatment advice further safety patient patients consumer consumers person people clinical medical urgent immediate care investigation evaluation admission transfer support any all this that these those their they have has with from only other when where which there been being either both and the signs symptoms sign symptom develop develops occur occurs present presents presenting experiencing experience become becomes".split(
    " ",
  ),
);
const reasonPhrase =
  /\b(?:(?:urgent(?:ly)?|immediate(?:ly)?|emergency|escalat(?:e|ed|ion))\b[^.;:!?\n]{0,80}?|(?:needed|required|indicated|recommended|warranted|advised|necessary)(?:\s+(?:only|urgently|immediately))?\s+)\b(?:for|with|if|when)\s+([^.;:!?\n]+)/gi;

const stem = (word: string) => word.replace(/(?:ies|y)$/, "i").replace(/(?:ing|ed|es|s|e)$/, "");
const stems = (text: string) => new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).map(stem));

function reasons(claim: string) {
  const words = new Set<string>();
  for (const match of claim.matchAll(reasonPhrase)) {
    for (const word of match[1].toLowerCase().match(/[a-z]{4,}/g) ?? [])
      if (!notAReason.has(word)) words.add(stem(word));
  }
  return words;
}

const order = /\b(before|prior\s+to|after|following)\s+(?:(?:the|an?|each|any|every|giving|taking)\s+)*([a-z]{4,})/gi;
function orderedEvents(text: string) {
  return new Set(
    [...text.matchAll(order)].map(
      (match) => `${/^(?:before|prior)/i.test(match[1]) ? "before" : "after"}:${stem(match[2].toLowerCase())}`,
    ),
  );
}

/** True when the claim names a recipient, a restriction, a reason or an order that its source does not. */
export function altersInstruction(claim: string, evidence: string, adjacent = "") {
  const claimed = recipients(claim);
  if (claimed.size > 0) {
    const inSegment = recipients(evidence);
    const allowed = inSegment.size > 0 ? inSegment : new Set([...rolesIn(evidence), ...recipients(adjacent)]);
    if ([...claimed].some((role) => !allowed.has(role))) return true;
  }
  if (restriction.test(claim) && !sourceRestriction.test(evidence)) return true;
  const evidenceStems = stems(`${evidence} ${adjacent}`);
  if ([...reasons(claim)].some((word) => !evidenceStems.has(word))) return true;
  const actual = orderedEvents(evidence);
  return [...orderedEvents(claim)].some((event) => {
    const [position, what] = event.split(":");
    return !actual.has(event) && actual.has(`${position === "before" ? "after" : "before"}:${what}`);
  });
}
