/**
 * 開発用モックのための小さな YAML パーサ（サンプルの config.yaml / frontmatter が読める範囲）。
 * 本物の判定は Rust 側。ここは「読める / 読めない」を画面で確かめられれば十分。
 *
 * 対応：ブロックのマッピング・シーケンス、`|` `>` のブロックスカラー、`[a, b]` `{ a: b }`、
 * 引用符つき文字列、null / bool / 数値、行末コメント。
 */
import type { JsonValue } from "../lib/types";

export class MiniYamlError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(`${line} 行目: ${message}`);
    this.line = line;
  }
}

interface Line {
  no: number;
  indent: number;
  text: string;
  raw: string;
  blank: boolean;
}

type Parsed = readonly [JsonValue, number];

const KEY_RE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\-?:[\]{},][^:]*?|-[^\s:][^:]*?)\s*:(?:\s+(.*)|$)/;

function toLines(src: string): Line[] {
  return src.replace(/\r\n?/g, "\n").split("\n").map((raw, i) => {
    if (/^ *\t/.test(raw)) throw new MiniYamlError(i + 1, "インデントにタブは使えません");
    const indent = raw.length - raw.trimStart().length;
    const text = raw.slice(indent);
    return { no: i + 1, indent, text, raw, blank: text === "" || text.startsWith("#") };
  });
}

function skipBlank(lines: readonly Line[], i: number): number {
  let j = i;
  while (j < lines.length && lines[j].blank) j += 1;
  return j;
}

function stripComment(s: string): string {
  let quote: string | null = null;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) {
      return s.slice(0, i).trimEnd();
    }
  }
  return s.trimEnd();
}

function unquoteKey(key: string): string {
  if (key.startsWith('"')) return JSON.parse(key) as string;
  if (key.startsWith("'")) return key.slice(1, -1).replace(/''/g, "'");
  return key.trim();
}

function parseScalar(token: string, lineNo: number): JsonValue {
  const s = token.trim();
  if (s === "" || s === "~" || s === "null" || s === "Null" || s === "NULL") return null;
  if (s === "true" || s === "True") return true;
  if (s === "false" || s === "False") return false;
  if (s.startsWith('"')) {
    if (!/^"(?:[^"\\]|\\.)*"$/.test(s)) throw new MiniYamlError(lineNo, "引用符が閉じていません");
    return JSON.parse(s) as string;
  }
  if (s.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(s)) throw new MiniYamlError(lineNo, "引用符が閉じていません");
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[-+]?\d+$/.test(s)) return Number.parseInt(s, 10);
  if (/^[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?$/.test(s)) return Number.parseFloat(s);
  if (/:\s/.test(s) || s.endsWith(":")) {
    throw new MiniYamlError(lineNo, "値の中に「: 」があります。文字列なら引用符で囲んでください");
  }
  if (/^[[\]{}]/.test(s)) throw new MiniYamlError(lineNo, "括弧が閉じていません");
  return s;
}

function splitFlow(body: string, lineNo: number): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth += 1;
    else if (c === "]" || c === "}") depth -= 1;
    else if (c === "," && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  if (quote || depth !== 0) throw new MiniYamlError(lineNo, "括弧か引用符が閉じていません");
  const last = body.slice(start);
  if (last.trim() !== "" || parts.length > 0) parts.push(last);
  return parts.map((p) => p.trim()).filter((p) => p !== "");
}

function parseInline(token: string, lineNo: number): JsonValue {
  const s = token.trim();
  if (s.startsWith("[")) {
    if (!s.endsWith("]")) throw new MiniYamlError(lineNo, "[ が閉じていません");
    return splitFlow(s.slice(1, -1), lineNo).map((p) => parseInline(p, lineNo));
  }
  if (s.startsWith("{")) {
    if (!s.endsWith("}")) throw new MiniYamlError(lineNo, "{ が閉じていません");
    const out: Record<string, JsonValue> = {};
    for (const part of splitFlow(s.slice(1, -1), lineNo)) {
      const m = /^([^:]+?)\s*:\s*(.*)$/.exec(part);
      if (!m) throw new MiniYamlError(lineNo, `「${part}」はキーと値の組ではありません`);
      out[unquoteKey(m[1])] = parseInline(m[2], lineNo);
    }
    return out;
  }
  return parseScalar(s, lineNo);
}

function parseBlockScalar(lines: readonly Line[], i: number, parentIndent: number, header: string): Parsed {
  const collected: Line[] = [];
  let j = i;
  while (j < lines.length && (lines[j].text === "" || lines[j].indent > parentIndent)) {
    collected.push(lines[j]);
    j += 1;
  }
  while (collected.length > 0 && collected[collected.length - 1].text === "") {
    collected.pop();
  }
  const contentIndent = collected.find((l) => l.text !== "")?.indent ?? parentIndent + 2;
  const body = collected.map((l) => l.raw.slice(Math.min(contentIndent, l.indent)));
  const folded = header.startsWith(">");
  let text = folded ? body.join(" ").replace(/ {2,}/g, " ") : body.join("\n");
  if (!header.includes("-") && text !== "") text += "\n";
  return [text, j];
}

function parseMapValue(lines: readonly Line[], i: number, line: Line, rest: string): Parsed {
  if (/^[|>][-+]?$/.test(rest)) return parseBlockScalar(lines, i + 1, line.indent, rest);
  if (rest !== "") return [parseInline(rest, line.no), i + 1];
  const next = skipBlank(lines, i + 1);
  if (next < lines.length && lines[next].indent > line.indent) {
    return parseBlock(lines, next, lines[next].indent);
  }
  if (next < lines.length && lines[next].indent === line.indent && lines[next].text.startsWith("-")) {
    return parseSeq(lines, next, line.indent);
  }
  return [null, i + 1];
}

function parseMap(lines: readonly Line[], start: number, indent: number): Parsed {
  const out: Record<string, JsonValue> = {};
  let i = skipBlank(lines, start);
  while (i < lines.length) {
    const line = lines[i];
    if (line.indent < indent) break;
    if (line.indent > indent) throw new MiniYamlError(line.no, "インデントが揃っていません");
    if (line.text.startsWith("- ") || line.text === "-") break;
    const m = KEY_RE.exec(stripComment(line.text));
    if (!m) throw new MiniYamlError(line.no, "「キー: 値」の形になっていません");
    const [value, next] = parseMapValue(lines, i, line, (m[2] ?? "").trim());
    out[unquoteKey(m[1])] = value;
    i = skipBlank(lines, next);
  }
  return [out, i];
}

function parseSeq(lines: readonly Line[], start: number, indent: number): Parsed {
  const out: JsonValue[] = [];
  let i = skipBlank(lines, start);
  while (i < lines.length && lines[i].indent === indent && /^-( |$)/.test(lines[i].text)) {
    const line = lines[i];
    const rest = stripComment(line.text.slice(1)).trim();
    if (rest === "") {
      const next = skipBlank(lines, i + 1);
      const [value, after] =
        next < lines.length && lines[next].indent > indent
          ? parseBlock(lines, next, lines[next].indent)
          : ([null, i + 1] as const);
      out.push(value);
      i = skipBlank(lines, after);
      continue;
    }
    if (KEY_RE.test(rest) && !rest.startsWith("[") && !rest.startsWith("{")) {
      const offset = line.text.length - line.text.slice(1).trimStart().length;
      const patched = lines.slice();
      patched[i] = { ...line, indent: indent + offset, text: line.text.slice(offset) };
      const [value, after] = parseMap(patched, i, indent + offset);
      out.push(value);
      i = skipBlank(lines, after);
      continue;
    }
    out.push(parseInline(rest, line.no));
    i = skipBlank(lines, i + 1);
  }
  return [out, i];
}

function parseBlock(lines: readonly Line[], start: number, indent: number): Parsed {
  const i = skipBlank(lines, start);
  if (i >= lines.length) return [null, i];
  const text = lines[i].text;
  if (text.startsWith("- ") || text === "-") return parseSeq(lines, i, indent);
  if (!KEY_RE.test(stripComment(text))) {
    return [parseInline(stripComment(text), lines[i].no), i + 1];
  }
  return parseMap(lines, i, indent);
}

/** 空の文書は null。読めないときは MiniYamlError。 */
export function parseMiniYaml(src: string): JsonValue {
  const lines = toLines(src);
  const first = skipBlank(lines, 0);
  if (first >= lines.length) return null;
  const [value, next] = parseBlock(lines, first, lines[first].indent);
  const rest = skipBlank(lines, next);
  if (rest < lines.length) {
    throw new MiniYamlError(lines[rest].no, "インデントが揃っていません");
  }
  return value;
}
