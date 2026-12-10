/** Local structured scrub for JS/TS and JSON snapshots and diffs. Never executes the source. */
import { parse } from "@babel/parser";
import { scrubText } from "./scrub.js";

type Node = {
  type?: string;
  start?: number | null;
  end?: number | null;
  [key: string]: unknown;
};
type Range = { start: number; end: number };
const source = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const jsonSource = /\.json$/i;
const field =
  /(?:api[-_]?key|access[-_]?key|private[-_]?key|secret|token|passw(?:or)?d|credentials?)$/i;
const PACKAGE_DEP_MAPS = new Set([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "bundledDependencies",
  "overrides",
  "resolutions",
]);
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

function applyStructuredRanges(
  input: string,
  ranges: Range[],
): { text: string; structuredRedactions: number } {
  let text = input;
  // Collapse nested/overlapping ranges before changing offsets.
  const merged: Range[] = [];
  for (const r of ranges.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = merged[merged.length - 1];
    if (last && r.start < last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  for (const r of [...merged].reverse())
    text = text.slice(0, r.start) + '"[REDACTED]"' + text.slice(r.end);
  return { text: scrubText(text).text, structuredRedactions: merged.length };
}

function scrubJson(
  filename: string,
  input: string,
): { text: string; structuredRedactions: number } | null {
  if (input.length > 128 * 1024) return null;
  try {
    JSON.parse(input);
  } catch {
    return null;
  }
  const base = filename.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
  const isPackageJson = base === "package.json";
  const len = input.length;
  let pos = 0;
  let nodes = 0;
  const ranges: Range[] = [];

  const skipWs = () => {
    while (pos < len) {
      const ch = input.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) pos++;
      else break;
    }
  };

  const scanString = (): Range | null => {
    if (input.charCodeAt(pos) !== 0x22) return null;
    const start = pos++;
    while (pos < len) {
      const ch = input.charCodeAt(pos);
      if (ch === 0x22) {
        pos++;
        return { start, end: pos };
      }
      if (ch === 0x5c) {
        pos += 2;
        if (pos > len) return null;
      } else {
        pos++;
      }
    }
    return null;
  };

  const scanPrimitive = (): Range | null => {
    const start = pos;
    while (pos < len) {
      const ch = input.charCodeAt(pos);
      if (
        ch === 0x20 ||
        ch === 0x09 ||
        ch === 0x0a ||
        ch === 0x0d ||
        ch === 0x2c ||
        ch === 0x5d ||
        ch === 0x7d ||
        ch === 0x3a
      ) {
        break;
      }
      pos++;
    }
    return pos > start ? { start, end: pos } : null;
  };

  const scanValue = (
    depth: number,
    skipDirectFieldMatch: boolean,
  ): Range | null => {
    if (depth > 128 || ++nodes > 120_000) return null;
    skipWs();
    if (pos >= len) return null;
    const start = pos;
    const ch = input.charCodeAt(pos);
    if (ch === 0x22) return scanString();
    if (ch === 0x7b) {
      pos++;
      skipWs();
      if (pos < len && input.charCodeAt(pos) === 0x7d) {
        pos++;
        return { start, end: pos };
      }
      while (pos < len) {
        skipWs();
        const keySpan = scanString();
        if (!keySpan) return null;
        let key: string;
        try {
          key = JSON.parse(input.slice(keySpan.start, keySpan.end)) as string;
        } catch {
          return null;
        }
        if (typeof key !== "string") return null;
        skipWs();
        if (pos >= len || input.charCodeAt(pos) !== 0x3a) return null;
        pos++;
        const childSkip =
          isPackageJson && depth === 0 && PACKAGE_DEP_MAPS.has(key);
        const valSpan = scanValue(depth + 1, childSkip);
        if (!valSpan) return null;
        if (
          !skipDirectFieldMatch &&
          field.test(key) &&
          input.slice(valSpan.start, valSpan.end) !== "null"
        ) {
          ranges.push({ start: valSpan.start, end: valSpan.end });
        }
        skipWs();
        if (pos < len && input.charCodeAt(pos) === 0x2c) {
          pos++;
          continue;
        }
        if (pos < len && input.charCodeAt(pos) === 0x7d) {
          pos++;
          return { start, end: pos };
        }
        return null;
      }
      return null;
    }
    if (ch === 0x5b) {
      pos++;
      skipWs();
      if (pos < len && input.charCodeAt(pos) === 0x5d) {
        pos++;
        return { start, end: pos };
      }
      while (pos < len) {
        const valSpan = scanValue(depth + 1, false);
        if (!valSpan) return null;
        skipWs();
        if (pos < len && input.charCodeAt(pos) === 0x2c) {
          pos++;
          continue;
        }
        if (pos < len && input.charCodeAt(pos) === 0x5d) {
          pos++;
          return { start, end: pos };
        }
        return null;
      }
      return null;
    }
    return scanPrimitive();
  };

  const root = scanValue(0, false);
  if (!root) return null;
  skipWs();
  if (pos !== len) return null;
  return applyStructuredRanges(input, ranges);
}

/** Invalid supported source is withheld rather than falling back to regex before verification. */
export function scrubSource(
  filename: string,
  input: string,
): { text: string; structuredRedactions: number } | null {
  if (jsonSource.test(filename)) return scrubJson(filename, input);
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
  const ranges: Range[] = [];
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
  return applyStructuredRanges(input, ranges);
}
