// Regenerates ios/BorderlessPulse/Categories.swift from web/categories.js, so the iPhone app
// sorts roles with exactly the same word rules as the web app and the server.
// Usage: node ios/scripts/gen-categories.mjs
import { writeFileSync } from 'node:fs';
import { CATEGORIES } from '../../web/categories.js';
const esc = (s) => s.replace(/"#/g, '"\\#');
const lines = CATEGORIES.map((c) => {
  if (c.re.source.includes('"#')) throw new Error(`cannot embed ${c.key}`);
  return `    .init(key: "${c.key}", label: "${c.label}", pattern: #"${c.re.source}"#),`;
});
writeFileSync(new URL('../BorderlessPulse/Categories.swift', import.meta.url), `// Generated from web/categories.js by ios/scripts/gen-categories.mjs. Do not edit by hand.
import Foundation

struct RoleCategory: Identifiable, Hashable {
    let key: String
    let label: String
    let pattern: String
    var id: String { key }
}

enum Categories {
    static let all: [RoleCategory] = [
${lines.join('\n')}
    ]
    static let label: [String: String] = Dictionary(uniqueKeysWithValues: all.map { ($0.key, $0.label) })
    // Every JS pattern is case-insensitive (/i); NSRegularExpression is ICU, which supports the
    // same bounded lookbehinds.
    private static let regexes: [NSRegularExpression] = all.map { try! NSRegularExpression(pattern: $0.pattern, options: [.caseInsensitive]) }

    /// Indexes into \`all\` for one posting title; the board's departments only when the title matches nothing.
    static func of(_ title: String, departments: [String] = []) -> [Int] {
        for text in [title, departments.joined(separator: " / ")] where !text.isEmpty {
            let range = NSRange(text.startIndex..., in: text)
            let out = regexes.indices.filter { regexes[$0].firstMatch(in: text, options: [], range: range) != nil }
            if !out.isEmpty { return out }
        }
        return []
    }
}
`);
console.log(`${CATEGORIES.length} categories`);
