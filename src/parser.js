/*
 * Just the Steps - step parser.
 * Pure JavaScript. Runs in the extension panel and in Node (for tests).
 * No DOM APIs are used: HTML is parsed by the small tree builder below.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.JustTheSteps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'template']);
  const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'canvas', 'iframe', 'object', 'embed', 'button', 'select', 'textarea', 'input', 'head', 'title', 'meta', 'link']);
  const CHROME_TAGS = new Set(['nav', 'footer', 'aside']);
  const BLOCK_TAGS = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
  const HEADING_RE = /^h([1-6])$/;

  const NAMED_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', mdash: '\u2014', ndash: '\u2013',
    hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201C', rdquo: '\u201D', copy: '\u00A9',
    reg: '\u00AE', trade: '\u2122', times: '\u00D7', middot: '\u00B7', laquo: '\u00AB', raquo: '\u00BB',
    rarr: '\u2192', larr: '\u2190', deg: '\u00B0', frac12: '\u00BD', bull: '\u2022'
  };

  function decodeEntities(str) {
    if (str.indexOf('&') === -1) return str;
    return str.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]{1,31});/g, function (m, body) {
      if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!isFinite(code) || code <= 0 || code > 0x10ffff) return m;
        try { return String.fromCodePoint(code); } catch (e) { return m; }
      }
      const named = NAMED_ENTITIES[body.toLowerCase()];
      return named === undefined ? m : named;
    });
  }

  function parseAttrs(str) {
    const attrs = {};
    const re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(str))) {
      const key = m[1].toLowerCase();
      if (key in attrs) continue;
      const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
      attrs[key] = decodeEntities(value);
    }
    return attrs;
  }

  function autoClose(tag, stack) {
    const top = function () { return stack[stack.length - 1]; };
    let k;
    if (tag === 'li') {
      for (k = stack.length - 1; k > 0; k--) {
        const t = stack[k].tag;
        if (t === 'li') { stack.length = k; break; }
        if (t === 'ul' || t === 'ol' || t === 'menu' || t === 'table' || t === 'td' || t === 'th') break;
      }
    } else if (tag === 'dt' || tag === 'dd') {
      for (k = stack.length - 1; k > 0; k--) {
        const t = stack[k].tag;
        if (t === 'dt' || t === 'dd') { stack.length = k; break; }
        if (t === 'dl' || t === 'div') break;
      }
    } else if (tag === 'td' || tag === 'th') {
      for (k = stack.length - 1; k > 0; k--) {
        const t = stack[k].tag;
        if (t === 'td' || t === 'th') { stack.length = k; break; }
        if (t === 'tr' || t === 'table') break;
      }
    } else if (tag === 'tr') {
      for (k = stack.length - 1; k > 0; k--) {
        const t = stack[k].tag;
        if (t === 'tr') { stack.length = k; break; }
        if (t === 'table') break;
      }
    } else if (tag === 'option') {
      if (top().tag === 'option') stack.pop();
    }
    if (BLOCK_TAGS.has(tag) && top().tag === 'p') stack.pop();
  }

  function closeTag(tag, stack) {
    for (let k = stack.length - 1; k > 0; k--) {
      const t = stack[k].tag;
      if (t === tag) { stack.length = k; return; }
      if (tag === 'li' && (t === 'ul' || t === 'ol' || t === 'menu')) return;
      if ((tag === 'td' || tag === 'th' || tag === 'tr') && (t === 'table' || t === 'tbody' || t === 'thead' || t === 'tfoot')) return;
      if ((tag === 'dt' || tag === 'dd') && t === 'dl') return;
    }
  }

  function parseHTML(html) {
    html = String(html == null ? '' : html);
    const root = { type: 'element', tag: '#root', attrs: {}, children: [], parent: null };
    const stack = [root];
    const len = html.length;
    let i = 0;
    const top = function () { return stack[stack.length - 1]; };
    const addText = function (text) { if (text) top().children.push({ type: 'text', text: text, parent: top() }); };

    while (i < len) {
      const lt = html.indexOf('<', i);
      if (lt === -1) { addText(decodeEntities(html.slice(i))); break; }
      if (lt > i) addText(decodeEntities(html.slice(i, lt)));
      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (html[lt + 1] === '!' || html[lt + 1] === '?') {
        const end = html.indexOf('>', lt);
        i = end === -1 ? len : end + 1;
        continue;
      }
      const m = /^<\/?([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(lt, lt + 64));
      if (!m) { addText('<'); i = lt + 1; continue; }
      let j = lt + m[0].length;
      let quote = null;
      while (j < len) {
        const c = html[j];
        if (quote) { if (c === quote) quote = null; }
        else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
        j++;
      }
      if (j >= len) { addText(decodeEntities(html.slice(lt))); break; }
      const isEnd = html[lt + 1] === '/';
      const tag = m[1].toLowerCase();
      const attrStr = isEnd ? '' : html.slice(lt + m[0].length, j);
      i = j + 1;
      if (isEnd) { closeTag(tag, stack); continue; }

      autoClose(tag, stack);
      const el = { type: 'element', tag: tag, attrs: parseAttrs(attrStr), children: [], parent: top() };
      top().children.push(el);
      if (VOID_TAGS.has(tag) || /\/\s*$/.test(attrStr)) continue;

      if (RAW_TAGS.has(tag)) {
        const re = new RegExp('</' + tag + '\\s*>', 'i');
        const rest = html.slice(i);
        const mm = re.exec(rest);
        const raw = mm ? rest.slice(0, mm.index) : rest;
        if (raw) el.children.push({ type: 'text', text: tag === 'title' || tag === 'textarea' ? decodeEntities(raw) : raw, parent: el });
        i = mm ? i + mm.index + mm[0].length : len;
        continue;
      }
      stack.push(el);
    }
    return root;
  }

  function isHidden(el) {
    const a = el.attrs;
    if (!a) return false;
    if ('hidden' in a) return true;
    if (String(a['aria-hidden'] || '').toLowerCase() === 'true') return true;
    if (a.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style)) return true;
    return false;
  }

  function isSkipped(el) {
    return SKIP_TAGS.has(el.tag) || CHROME_TAGS.has(el.tag) || isHidden(el);
  }

  function cleanText(s) {
    return String(s == null ? '' : s)
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .replace(/[\u00A0\s]+/g, ' ')
      .trim();
  }

  function cleanCode(s) {
    s = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ');
    let lines = s.split('\n');
    while (lines.length && lines[0].trim() === '') lines.shift();
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    let min = Infinity;
    for (const l of lines) {
      if (l.trim()) min = Math.min(min, l.match(/^[ \t]*/)[0].length);
    }
    if (!isFinite(min)) min = 0;
    lines = lines.map(function (l) {
      return l.slice(Math.min(min, l.match(/^[ \t]*/)[0].length)).replace(/\s+$/, '');
    });
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function rawText(node) {
    let s = '';
    for (const c of node.children) {
      if (c.type === 'text') { s += c.text; continue; }
      if (isHidden(c)) continue;
      if (c.tag === 'br') { s += '\n'; continue; }
      s += rawText(c);
    }
    return s;
  }

  function collectText(node, skipNodes, out) {
    for (const child of node.children) {
      if (child.type === 'text') { out.push(child.text); continue; }
      if (skipNodes && skipNodes.has(child)) continue;
      if (SKIP_TAGS.has(child.tag) || isHidden(child)) continue;
      if (child.tag === 'br') { out.push(' '); continue; }
      if (child.tag === 'img') continue;
      collectText(child, skipNodes, out);
      if (BLOCK_TAGS.has(child.tag)) out.push(' ');
    }
  }

  function textOf(node, skipNodes) {
    const out = [];
    collectText(node, skipNodes || null, out);
    return out.join('');
  }

  function isBlockCode(codeEl) {
    const parent = codeEl.parent;
    if (!parent) return false;
    const raw = rawText(codeEl);
    if (raw.indexOf('\n') !== -1) return true;
    if (!cleanText(raw)) return false;
    let other = '';
    for (const c of parent.children) {
      if (c === codeEl) continue;
      if (c.type === 'text') other += c.text;
      else if (c.type === 'element') {
        if (SKIP_TAGS.has(c.tag) || isHidden(c)) continue;
        other += textOf(c);
      }
    }
    return cleanText(other) === '';
  }

  function collectCodeBlocks(root) {
    const texts = [];
    const nodes = [];
    (function walk(node) {
      for (const c of node.children) {
        if (c.type !== 'element') continue;
        if (isHidden(c) || SKIP_TAGS.has(c.tag)) continue;
        if (c.tag === 'pre') {
          const t = cleanCode(rawText(c));
          if (t) { texts.push(t); nodes.push(c); }
          continue;
        }
        if (c.tag === 'code') {
          if (isBlockCode(c)) {
            const t = cleanCode(rawText(c));
            if (t) { texts.push(t); nodes.push(c); }
          }
          continue;
        }
        walk(c);
      }
    })(root);
    return { texts: texts, nodes: nodes };
  }

  function linkCharsOf(rootEl, skipNodes) {
    let n = 0;
    (function walk(node) {
      for (const c of node.children) {
        if (c.type !== 'element') continue;
        if (skipNodes && skipNodes.has(c)) continue;
        if (SKIP_TAGS.has(c.tag) || isHidden(c)) continue;
        if (c.tag === 'a') { n += cleanText(textOf(c)).length; continue; }
        walk(c);
      }
    })(rootEl);
    return n;
  }

  // Step text prefixes: "Step 1:", "Step 3 -", "Part 2:", "1.", "2)".
  // "1.5 cups" and "10-15 minutes" are not prefixes.
  const STEP_WORD_RE = /^\s*step\s*[#:]?\s*(?:\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b\s*[:.\-\u2013\u2014)]?\s*/i;
  const PART_WORD_RE = /^\s*(?:part|phase)\s*[#:]?\s*(?:\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b\s*[:.\-\u2013\u2014)]?\s*/i;
  const NUM_PREFIX_RE = /^\s*\d{1,2}\s*[.)](?!\d)\s*/;
  const NUM_PREFIX_CONTENT_RE = /^\s*\d{1,2}\s*[.)](?!\d)\s*\S/;

  function stripStepPrefix(text) {
    const s = String(text == null ? '' : text).trim();
    const m = STEP_WORD_RE.exec(s) || PART_WORD_RE.exec(s) || NUM_PREFIX_RE.exec(s);
    if (m) return s.slice(m[0].length).trim();
    return s;
  }

  function hasStepWord(s) {
    return STEP_WORD_RE.test(s) || PART_WORD_RE.test(s);
  }

  function hasStepPrefix(s) {
    return hasStepWord(s) || NUM_PREFIX_CONTENT_RE.test(s);
  }

  // __P3__
});
