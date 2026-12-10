/** Local structured scrub for JS/TS snapshots and diffs. Never executes the source. */
import { parse } from "@babel/parser";
import { scrubText } from "./scrub.js";

type Node = {
  type?: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
};
const source = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const field =
  /(?:api[-_]?key|access[-_]?key|private[-_]?key|secret|token|passw(?:or)?d|credentials?)$/i;
const wrappers = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TypeCastExpression",
  "TSNonNullExpression",
]);
const leaves = new Set([
  "StringLiteral",
  "NumericLiteral",
  "TemplateLiteral",
  "BinaryExpression",
  "ConditionalExpression",
  "CallExpression",
  "NewExpression",
  "ArrayExpression",
  "ObjectExpression",
  "BooleanLiteral",
  "BigIntLiteral",
]);
const named = (node: Node | undefined): string => {
  if (!node) return "";
  if (
    node.type === "MemberExpression" ||
    node.type === "OptionalMemberExpression"
  )
    return named(node.property as Node);
  if (node.type === "Identifier" || node.type === "PrivateName")
    return String(node.name ?? (node.id as Node | undefined)?.name ?? "");
  if (node.type === "StringLiteral") return String(node.value ?? "");
  return "";
};

/** Invalid supported source is withheld rather than falling back to regex before verification. */
export function scrubSource(
  filename: string,
  input: string,
): { text: string; structuredRedactions: number } | null {
  if (!source.test(filename))
    return { text: scrubText(input).text, structuredRedactions: 0 };
  if (input.length > 128 * 1024) return null;
  let tree;
  try {
    tree = parse(input, {
      sourceType: "unambiguous",
      plugins: [
        ...(/\.[cm]?tsx?$/i.test(filename) ? ["typescript" as const] : []),
        ...(/\.[jt]sx$/i.test(filename) ? ["jsx" as const] : []),
      ],
      attachComment: false,
    });
  } catch {
    return null;
  }
  const ranges: { start: number; end: number }[] = [];
  const stack: unknown[] = [tree.program];
  const seen = new Set<object>();
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    if (seen.size > 120_000) return null;
    if (Array.isArray(value)) {
      for (const item of value) stack.push(item);
      continue;
    }
    const node = value as Node;
    let label = "";
    let child: Node | undefined;
    if (node.type === "VariableDeclarator") {
      label = named(node.id as Node);
      child = node.init as Node;
    } else if (
      node.type === "ObjectProperty" ||
      node.type === "ClassProperty" ||
      node.type === "ClassPrivateProperty"
    ) {
      label = named(node.key as Node);
      child = node.value as Node;
    } else if (
      node.type === "AssignmentExpression" ||
      node.type === "AssignmentPattern"
    ) {
      label = named(node.left as Node);
      child = node.right as Node;
    }
    if (child && label && field.test(label)) {
      while (child.type && wrappers.has(child.type))
        child = child.expression as Node;
      if (
        child.type &&
        leaves.has(child.type) &&
        typeof child.start === "number" &&
        typeof child.end === "number"
      )
        ranges.push({ start: child.start, end: child.end });
    }
    for (const sub of Object.values(node))
      if (sub && typeof sub === "object") stack.push(sub);
  }
  let text = input;
  // Collapse nested/overlapping ranges before changing offsets.
  const merged: typeof ranges = [];
  for (const r of ranges.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = merged[merged.length - 1];
    if (last && r.start < last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  for (const r of [...merged].reverse())
    text = text.slice(0, r.start) + '"[REDACTED]"' + text.slice(r.end);
  return { text: scrubText(text).text, structuredRedactions: merged.length };
}
