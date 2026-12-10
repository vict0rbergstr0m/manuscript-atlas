type NameTarget = { names: string[]; target: string };
const wiki = String.raw`\[\[([^|\]\r\n]+)(?:\|([^\]\r\n]+))?\]\]`;
const wikiTokens = new RegExp(wiki, "g");

export function visibleWikiLabels(text: string) {
  return text.replace(wikiTokens, (_token, target, label) => label ?? target);
}

export function nameMatcher(entries: NameTarget[]) {
  const targets = new Map<string, Set<string>>();
  for (const { names, target } of entries) {
    for (const name of names) {
      const key = name.trim().normalize("NFC");
      if (!key) continue;
      const matches = targets.get(key) ?? new Set<string>();
      matches.add(target);
      targets.set(key, matches);
    }
  }

  const alternatives = [...targets.keys()].sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const name = alternatives.length ? String.raw`|(?<![\p{L}\p{M}\p{N}_])(?:${alternatives.join("|")})(?![\p{L}\p{M}\p{N}_])` : "";
  const pattern = new RegExp(wiki + name, "gu");

  function resolve(name: string) {
    const matches = targets.get(name.trim());
    return matches?.size === 1 ? matches.values().next().value : undefined;
  }

  function* tokens(normalizedText: string) {
    for (const match of normalizedText.matchAll(pattern)) {
      const [token, wikiTarget, wikiLabel] = match;
      yield {
        index: match.index,
        length: token.length,
        label: wikiLabel ?? wikiTarget ?? token,
        target: resolve(wikiTarget ?? token),
      };
    }
  }

  return { tokens };
}
