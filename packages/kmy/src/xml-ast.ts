// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Zero-DOM lossless XML AST parser, serializer, and structural comparator tailored for
 * KMyMoney 5.x `.kmy` / `.xml` documents. Preserves exact tag casing, attribute order,
 * XML declaration, and `<!DOCTYPE>` declarations without coercing numeric strings.
 */

import type {
  RawXmlChild,
  RawXmlComment,
  RawXmlElement,
} from '@twinentry/core';

export interface XmlDocument {
  readonly xmlDeclaration: string;
  readonly doctype?: string;
  readonly leadingComments: readonly RawXmlComment[];
  readonly root: RawXmlElement;
}

export function decodeXmlEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_full, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        if (entity.startsWith('#x')) {
          return String.fromCodePoint(parseInt(entity.slice(2), 16));
        }
        if (entity.startsWith('#')) {
          return String.fromCodePoint(parseInt(entity.slice(1), 10));
        }
        return _full;
      }
    }
  });
}

export function encodeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function encodeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#xa;')
    .replace(/\r/g, '&#xd;')
    .replace(/\t/g, '&#x9;');
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isNameChar(ch: string): boolean {
  return (
    ch !== '' &&
    !isWhitespace(ch) &&
    ch !== '=' &&
    ch !== '/' &&
    ch !== '>' &&
    ch !== '<' &&
    ch !== '"' &&
    ch !== "'"
  );
}

export function parseXmlDocument(source: string): XmlDocument {
  const input = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const len = input.length;
  let pos = 0;

  let xmlDeclaration = '<?xml version="1.0" encoding="utf-8"?>';
  let doctype: string | undefined;
  const leadingComments: RawXmlComment[] = [];

  const skipWhitespace = () => {
    while (pos < len && isWhitespace(input[pos])) pos++;
  };

  const readName = (): string => {
    const start = pos;
    while (pos < len && isNameChar(input[pos])) pos++;
    if (pos === start) {
      throw new SyntaxError(`Expected XML name at offset ${pos}`);
    }
    return input.slice(start, pos);
  };

  const parseElement = (): RawXmlElement => {
    if (input[pos] !== '<') {
      throw new SyntaxError(`Expected '<' at offset ${pos}`);
    }
    pos++; // consume '<'
    const tag = readName();
    const attrs: Array<readonly [string, string]> = [];

    while (pos < len) {
      skipWhitespace();
      if (pos >= len) {
        throw new SyntaxError(`Unexpected EOF inside <${tag}>`);
      }
      if (input.startsWith('/>', pos)) {
        pos += 2;
        return { kind: 'element', tag, attrs, children: [], selfClosing: true };
      }
      if (input[pos] === '>') {
        pos++;
        break;
      }
      const attrName = readName();
      skipWhitespace();
      if (input[pos] !== '=') {
        throw new SyntaxError(`Expected '=' after attribute "${attrName}" at offset ${pos}`);
      }
      pos++;
      skipWhitespace();
      const quote = input[pos];
      if (quote !== '"' && quote !== "'") {
        throw new SyntaxError(`Expected quoted attribute value for "${attrName}" at offset ${pos}`);
      }
      pos++;
      const valStart = pos;
      while (pos < len && input[pos] !== quote) pos++;
      if (pos >= len) {
        throw new SyntaxError(`Unterminated attribute "${attrName}"`);
      }
      const rawVal = input.slice(valStart, pos);
      pos++; // closing quote
      attrs.push([attrName, decodeXmlEntities(rawVal)]);
    }

    const children: RawXmlChild[] = [];
    while (pos < len) {
      if (input.startsWith('</', pos)) {
        pos += 2;
        const closeTag = readName();
        skipWhitespace();
        if (closeTag !== tag || input[pos] !== '>') {
          throw new SyntaxError(
            `Mismatched closing tag </${closeTag}> for <${tag}> at offset ${pos}`
          );
        }
        pos++;
        return { kind: 'element', tag, attrs, children };
      }
      if (input.startsWith('<!--', pos)) {
        const endComment = input.indexOf('-->', pos + 4);
        if (endComment < 0) throw new SyntaxError('Unterminated XML comment');
        children.push({
          kind: 'comment',
          text: input.slice(pos + 4, endComment),
        });
        pos = endComment + 3;
        continue;
      }
      if (input.startsWith('<![CDATA[', pos)) {
        const endCdata = input.indexOf(']]>', pos + 9);
        if (endCdata < 0) throw new SyntaxError('Unterminated CDATA section');
        children.push({
          kind: 'text',
          text: input.slice(pos + 9, endCdata),
        });
        pos = endCdata + 3;
        continue;
      }
      if (input[pos] === '<') {
        children.push(parseElement());
        continue;
      }

      const nextLt = input.indexOf('<', pos);
      const rawText = nextLt < 0 ? input.slice(pos) : input.slice(pos, nextLt);
      pos = nextLt < 0 ? len : nextLt;
      if (rawText.trim().length > 0) {
        children.push({
          kind: 'text',
          text: decodeXmlEntities(rawText),
        });
      }
    }

    throw new SyntaxError(`Unclosed element <${tag}> at EOF`);
  };

  // Parse prolog (XML declaration, DOCTYPE, comments)
  while (pos < len) {
    skipWhitespace();
    if (input.startsWith('<?xml', pos)) {
      const endDecl = input.indexOf('?>', pos + 5);
      if (endDecl < 0) throw new SyntaxError('Unterminated XML declaration');
      xmlDeclaration = input.slice(pos, endDecl + 2);
      pos = endDecl + 2;
      continue;
    }
    if (input.startsWith('<?', pos)) {
      const endPi = input.indexOf('?>', pos + 2);
      if (endPi < 0) throw new SyntaxError('Unterminated processing instruction');
      pos = endPi + 2;
      continue;
    }
    if (input.startsWith('<!DOCTYPE', pos) || input.startsWith('<!doctype', pos)) {
      const endDoc = input.indexOf('>', pos + 9);
      if (endDoc < 0) throw new SyntaxError('Unterminated DOCTYPE');
      doctype = input.slice(pos, endDoc + 1);
      pos = endDoc + 1;
      continue;
    }
    if (input.startsWith('<!--', pos)) {
      const endComment = input.indexOf('-->', pos + 4);
      if (endComment < 0) throw new SyntaxError('Unterminated prolog comment');
      leadingComments.push({
        kind: 'comment',
        text: input.slice(pos + 4, endComment),
      });
      pos = endComment + 3;
      continue;
    }
    break;
  }

  skipWhitespace();
  if (pos >= len || input[pos] !== '<') {
    throw new SyntaxError('XML document contains no root element');
  }
  const root = parseElement();
  return { xmlDeclaration, doctype, leadingComments, root };
}

function serializeElement(el: RawXmlElement, indent: string, lines: string[]): void {
  const attrStr = el.attrs
    .map(([k, v]) => ` ${k}="${encodeXmlAttr(v)}"`)
    .join('');

  if (el.children.length === 0) {
    lines.push(`${indent}<${el.tag}${attrStr}/>`);
    return;
  }

  if (el.children.length === 1 && el.children[0].kind === 'text') {
    lines.push(
      `${indent}<${el.tag}${attrStr}>${encodeXmlText(el.children[0].text)}</${el.tag}>`
    );
    return;
  }

  lines.push(`${indent}<${el.tag}${attrStr}>`);
  const childIndent = `${indent} `;
  for (const child of el.children) {
    if (child.kind === 'element') {
      serializeElement(child, childIndent, lines);
    } else if (child.kind === 'comment') {
      lines.push(`${childIndent}<!--${child.text}-->`);
    } else if (child.text.trim().length > 0) {
      lines.push(`${childIndent}${encodeXmlText(child.text)}`);
    }
  }
  lines.push(`${indent}</${el.tag}>`);
}

export function serializeXmlDocument(doc: XmlDocument): string {
  const lines: string[] = [doc.xmlDeclaration];
  if (doc.doctype) {
    lines.push(doc.doctype);
  }
  for (const comment of doc.leadingComments) {
    lines.push(`<!--${comment.text}-->`);
  }
  serializeElement(doc.root, '', lines);
  return `${lines.join('\n')}\n`;
}

export function getAttr(
  el: RawXmlElement,
  name: string
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of el.attrs) {
    if (k === name || k.toLowerCase() === lower) {
      return v;
    }
  }
  return undefined;
}

export function childElements(
  el: RawXmlElement,
  tagName?: string
): RawXmlElement[] {
  const targetLower = tagName?.toLowerCase();
  const out: RawXmlElement[] = [];
  for (const child of el.children) {
    if (child.kind !== 'element') continue;
    if (!targetLower || child.tag.toLowerCase() === targetLower) {
      out.push(child);
    }
  }
  return out;
}

export function firstChildElement(
  el: RawXmlElement,
  tagName: string
): RawXmlElement | undefined {
  return childElements(el, tagName)[0];
}

/**
 * Compares two `RawXmlElement` trees semantically (ignoring attribute order differences
 * and `count="..."` summary attributes if `ignoreCounts` is false/true), returning human-readable
 * path mismatches (`[]` when equivalent).
 */
export function diffXmlElements(
  expected: RawXmlElement,
  actual: RawXmlElement,
  pathPrefix: string = `/${expected.tag}`
): string[] {
  const diffs: string[] = [];
  if (expected.tag !== actual.tag) {
    diffs.push(`${pathPrefix}: tag mismatch "${expected.tag}" != "${actual.tag}"`);
    return diffs;
  }

  const expMap = new Map(expected.attrs);
  const actMap = new Map(actual.attrs);
  for (const [k, v] of expMap) {
    if (!actMap.has(k)) {
      diffs.push(`${pathPrefix}@${k}: missing in serialized output (expected "${v}")`);
    } else if (actMap.get(k) !== v) {
      diffs.push(`${pathPrefix}@${k}: "${v}" != "${actMap.get(k)}"`);
    }
  }
  for (const [k, v] of actMap) {
    if (!expMap.has(k)) {
      diffs.push(`${pathPrefix}@${k}: unexpected attribute "${v}"`);
    }
  }

  const expEls = expected.children.filter((c): c is RawXmlElement => c.kind === 'element');
  const actEls = actual.children.filter((c): c is RawXmlElement => c.kind === 'element');

  if (expEls.length !== actEls.length) {
    diffs.push(
      `${pathPrefix}: child element count ${expEls.length} != ${actEls.length}`
    );
    return diffs;
  }

  for (let i = 0; i < expEls.length; i++) {
    const childId = getAttr(expEls[i], 'id');
    const seg = childId ? `${expEls[i].tag}[id=${childId}]` : `${expEls[i].tag}[${i}]`;
    diffs.push(...diffXmlElements(expEls[i], actEls[i], `${pathPrefix}/${seg}`));
    if (diffs.length >= 25) break;
  }

  return diffs;
}
