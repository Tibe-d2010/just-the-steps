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

  function visibleElements(root) {
    const out = [];
    (function walk(node) {
      for (const c of node.children) {
        if (c.type !== 'element') continue;
        if (isSkipped(c)) continue;
        out.push(c);
        walk(c);
      }
    })(root);
    return out;
  }

  // Reading-order stream: headings, text and code blocks, with no double counting.
  function buildStream(root) {
    const tokens = [];
    (function walk(node) {
      for (const c of node.children) {
        if (c.type === 'text') {
          const t = cleanText(c.text);
          if (t) tokens.push({ type: 'text', text: t });
          continue;
        }
        if (isSkipped(c)) continue;
        if (HEADING_RE.test(c.tag)) {
          const txt = cleanText(textOf(c));
          if (txt) tokens.push({ type: 'heading', level: Number(c.tag[1]), text: txt, el: c });
          continue;
        }
        if (c.tag === 'pre') {
          const raw = cleanCode(rawText(c));
          if (raw) tokens.push({ type: 'code', text: raw });
          continue;
        }
        if (c.tag === 'code') {
          if (isBlockCode(c)) {
            const raw = cleanCode(rawText(c));
            if (raw) tokens.push({ type: 'code', text: raw });
          }
          continue;
        }
        if (c.tag === 'br') { tokens.push({ type: 'break' }); continue; }
        const block = BLOCK_TAGS.has(c.tag);
        if (block) tokens.push({ type: 'break' });
        walk(c);
        if (block) tokens.push({ type: 'break' });
      }
    })(root);
    return tokens;
  }

  function contextOf(el) {
    let inMain = false;
    let hint = false;
    for (let p = el && el.parent; p && p.tag !== '#root'; p = p.parent) {
      const a = p.attrs || {};
      if (p.tag === 'main' || p.tag === 'article' || a.role === 'main') inMain = true;
      const s = String(a.class || '') + ' ' + String(a.id || '');
      if (/(?:^|[\s_-])(?:step|steps|steps\d+|instructions?|recipe|tutorial|how-?to|guide|directions|method|procedure|walkthrough)(?:$|[\s_-])/i.test(s)) hint = true;
    }
    return { inMain: inMain, hint: hint };
  }

  const MAX_STEP_TEXT = 4000;

  function finishText(raw, code, sub, el, skipNodes) {
    let text = stripStepPrefix(raw);
    if (text.length > MAX_STEP_TEXT) text = text.slice(0, MAX_STEP_TEXT).trim() + '\u2026';
    return {
      text: text,
      code: code,
      sub: sub,
      textLen: text.length,
      linkChars: linkCharsOf(el, skipNodes),
      startedWithStepWord: hasStepWord(raw)
    };
  }

  function hasContent(step) {
    return Boolean(step.text || step.code.length || step.sub.length);
  }

  function directLi(el) {
    return el.children.filter(function (c) { return c.type === 'element' && c.tag === 'li' && !isHidden(c); });
  }

  function collectSubSteps(li) {
    const sub = [];
    function fromList(list) {
      for (const item of list.children) {
        if (item.type !== 'element' || item.tag !== 'li' || isHidden(item)) continue;
        const info = collectCodeBlocks(item);
        const skip = new Set(info.nodes);
        for (const c of item.children) {
          if (c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol')) skip.add(c);
        }
        const t = cleanText(textOf(item, skip));
        if (t) sub.push(t);
        for (const c of item.children) {
          if (c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol') && !isHidden(c)) fromList(c);
        }
      }
    }
    for (const c of li.children) {
      if (c.type !== 'element' || isHidden(c)) continue;
      if (c.tag === 'ul' || c.tag === 'ol') fromList(c);
      else if (c.tag === 'div' || c.tag === 'section') {
        for (const d of c.children) {
          if (d.type === 'element' && (d.tag === 'ul' || d.tag === 'ol') && !isHidden(d)) fromList(d);
        }
      }
    }
    return sub;
  }

  function stepFromListItem(li) {
    const info = collectCodeBlocks(li);
    const sub = collectSubSteps(li);
    const skip = new Set(info.nodes);
    for (const c of li.children) {
      if (c.type === 'element' && (c.tag === 'ul' || c.tag === 'ol')) skip.add(c);
    }
    const raw = cleanText(textOf(li, skip));
    return finishText(raw, info.texts, sub, li, skip);
  }

  function stepFromContainer(el) {
    const info = collectCodeBlocks(el);
    const skip = new Set(info.nodes);
    return finishText(cleanText(textOf(el, skip)), info.texts, [], el, skip);
  }

  function candidateFromOrderedList(ol) {
    if (ol.tag !== 'ol') return null;
    const items = directLi(ol);
    if (items.length < 2) return null;
    const steps = items.map(stepFromListItem).filter(hasContent);
    if (steps.length < 2) return null;
    return Object.assign({ kind: 'ol', steps: steps }, contextOf(ol));
  }

  function candidateFromPatternList(list) {
    const items = directLi(list);
    if (items.length < 2) return null;
    const matched = [];
    for (const li of items) {
      const info = collectCodeBlocks(li);
      const raw = cleanText(textOf(li, new Set(info.nodes)));
      if (hasStepPrefix(raw)) matched.push(li);
    }
    if (matched.length < 2 || matched.length < Math.ceil(items.length / 2)) return null;
    const steps = matched.map(stepFromListItem).filter(hasContent);
    if (steps.length < 2) return null;
    return Object.assign({ kind: 'pattern-list', steps: steps }, contextOf(list));
  }

  function isStepHeadingText(text) {
    return /\bstep\b/i.test(text) || PART_WORD_RE.test(text) || NUM_PREFIX_CONTENT_RE.test(text);
  }

  function candidateFromHeadings(stream) {
    const steps = [];
    let inMain = false;
    let hint = false;
    for (let i = 0; i < stream.length; i++) {
      const t = stream[i];
      if (t.type !== 'heading' || !isStepHeadingText(t.text)) continue;
      const ctx = contextOf(t.el);
      if (ctx.inMain) inMain = true;
      if (ctx.hint) hint = true;
      const texts = [];
      const codes = [];
      for (let j = i + 1; j < stream.length; j++) {
        const s = stream[j];
        if (s.type === 'heading' && (isStepHeadingText(s.text) || s.level <= t.level)) break;
        if (s.type === 'text' || s.type === 'heading') texts.push(s.text);
        else if (s.type === 'code' && codes.length < 8) codes.push(s.text);
      }
      const headText = stripStepPrefix(t.text);
      const body = cleanText(texts.join(' '));
      let text;
      if (headText && body) text = headText.replace(/[:.\-\u2013\u2014]$/, '') + ': ' + body;
      else text = headText || body;
      if (text.length > MAX_STEP_TEXT) text = text.slice(0, MAX_STEP_TEXT).trim() + '\u2026';
      steps.push({ text: text, code: codes, sub: [], textLen: text.length, linkChars: 0, startedWithStepWord: hasStepWord(t.text) });
    }
    if (steps.length < 2) return null;
    return { kind: 'headings', steps: steps, inMain: inMain, hint: hint };
  }

  const STEP_BLOCK_TOKEN_RE = /^(?:step|steps\d+|step[-_]?\d+|instruction|step[-_](?:item|block|card|box|content|body|row|panel|section))$/i;

  function hasStepMarker(el) {
    if (el.tag === 'ul' || el.tag === 'ol' || el.tag === 'li' || el.tag === 'pre' || el.tag === 'code' || HEADING_RE.test(el.tag)) return false;
    const a = el.attrs || {};
    if ('data-step' in a) return true;
    const cls = String(a.class || '');
    if (cls.split(/\s+/).some(function (t) { return STEP_BLOCK_TOKEN_RE.test(t); })) return true;
    return STEP_BLOCK_TOKEN_RE.test(String(a.id || ''));
  }

  function candidateFromStepBlocks(elements) {
    const marked = elements.filter(hasStepMarker);
    if (marked.length < 2) return null;
    const set = new Set(marked);
    const inner = marked.filter(function (el) {
      for (let p = el.parent; p; p = p.parent) if (set.has(p)) return false;
      return true;
    });
    if (inner.length < 2) return null;
    const steps = inner.map(stepFromContainer).filter(hasContent);
    if (steps.length < 2) return null;
    return Object.assign({ kind: 'step-blocks', steps: steps, els: inner }, contextOf(inner[0].parent));
  }

  const PREFIX_PARENTS = new Set(['div', 'section', 'article', 'main', 'body', 'td', 'blockquote']);

  function candidateFromSiblingPrefixes(elements) {
    const out = [];
    for (const parent of elements) {
      if (!PREFIX_PARENTS.has(parent.tag)) continue;
      const kids = parent.children.filter(function (c) { return c.type === 'element' && !isHidden(c) && !SKIP_TAGS.has(c.tag); });
      if (kids.length < 2) continue;
      const matched = [];
      for (const k of kids) {
        if (k.tag === 'ul' || k.tag === 'ol' || k.tag === 'pre' || HEADING_RE.test(k.tag)) continue;
        const info = collectCodeBlocks(k);
        const raw = cleanText(textOf(k, new Set(info.nodes)));
        if (hasStepPrefix(raw)) matched.push(k);
      }
      if (matched.length < 2 || matched.length < Math.ceil(kids.length / 2)) continue;
      const steps = matched.map(stepFromContainer).filter(hasContent);
      if (steps.length >= 2) out.push(Object.assign({ kind: 'prefix-blocks', steps: steps, els: matched }, contextOf(parent)));
    }
    return out;
  }

  function scoreCandidate(c) {
    const n = c.steps.length;
    let score;
    if (c.kind === 'ol') score = 8 + 2 * Math.min(n, 30);
    else if (c.kind === 'headings') score = 10 + 2.5 * Math.min(n, 30);
    else if (c.kind === 'pattern-list') score = 6 + 2 * Math.min(n, 30);
    else score = 4 + 1.5 * Math.min(n, 30);
    if (n > 40) score -= (n - 40) * 0.3;

    let totalLen = 0;
    let codeSteps = 0;
    let subCount = 0;
    let linkOnly = 0;
    let tiny = 0;
    let stepWords = 0;
    for (const s of c.steps) {
      totalLen += s.textLen;
      if (s.code.length) codeSteps++;
      subCount += s.sub.length;
      if (s.linkChars > 0 && s.linkChars / Math.max(1, s.textLen) > 0.6) linkOnly++;
      if (s.textLen < 12 && !s.code.length && !s.sub.length) tiny++;
      if (s.startedWithStepWord) stepWords++;
    }
    score += Math.min(6, totalLen / n / 25);
    score += Math.min(3, codeSteps * 0.6);
    score += Math.min(2, subCount * 0.4);
    score -= linkOnly * 1.8;
    score -= tiny * 0.8;
    score += stepWords * 0.8;
    if (c.inMain) score += 1.5;
    if (c.hint) score += 2;
    return score;
  }

  function collectHeadings(stream) {
    const out = [];
    const seen = new Set();
    for (const t of stream) {
      if (t.type !== 'heading') continue;
      const text = cleanText(t.text);
      if (text.length < 2) continue;
      const short = text.length > 140 ? text.slice(0, 139).trim() + '\u2026' : text;
      if (seen.has(short)) continue;
      seen.add(short);
      out.push(short);
      if (out.length >= 12) break;
    }
    return out;
  }

  function collectLinks(root) {
    const out = [];
    const seen = new Set();
    (function walk(node) {
      if (out.length >= 12) return;
      for (const c of node.children) {
        if (c.type !== 'element') continue;
        if (isSkipped(c)) continue;
        if (c.tag === 'a') {
          const href = String((c.attrs && c.attrs.href) || '').trim();
          if (!href || href[0] === '#' || /^javascript:/i.test(href)) continue;
          const text = cleanText(textOf(c));
          if (text.length < 2 || seen.has(href)) continue;
          seen.add(href);
          out.push({ text: text.length > 90 ? text.slice(0, 89).trim() + '\u2026' : text, href: href });
          continue;
        }
        walk(c);
        if (out.length >= 12) return;
      }
    })(root);
    return out;
  }

  function extract(html) {
    const root = parseHTML(html || '');
    const stream = buildStream(root);
    const elements = visibleElements(root);
    const candidates = [];

    for (const el of elements) {
      if (el.tag === 'ol') {
        const c = candidateFromOrderedList(el);
        if (c) candidates.push(c);
      } else if (el.tag === 'ul' || el.tag === 'menu') {
        const c = candidateFromPatternList(el);
        if (c) candidates.push(c);
      }
    }
    const hc = candidateFromHeadings(stream);
    if (hc) candidates.push(hc);
    const bc = candidateFromStepBlocks(elements);
    if (bc) candidates.push(bc);
    for (const c of candidateFromSiblingPrefixes(elements)) candidates.push(c);

    // A wrapper block (for example <body> around two step wrappers) is not a
    // step candidate when one of its matched elements holds another candidate.
    function contains(anc, node) {
      for (let p = node.parent; p; p = p.parent) if (p === anc) return true;
      return false;
    }
    const marked = candidates.filter(function (c) { return c.els && c.els.length; });
    const keep = candidates.filter(function (c) {
      if (!c.els) return true;
      return !marked.some(function (d) {
        if (d === c) return false;
        return c.els.some(function (a) { return d.els.some(function (b) { return b !== a && contains(a, b); }); });
      });
    });

    let best = null;
    let bestScore = -Infinity;
    for (const c of keep) {
      c.score = scoreCandidate(c);
      if (c.score > bestScore) { best = c; bestScore = c.score; }
    }
    return {
      steps: best ? best.steps.map(function (s) { return { text: s.text, code: s.code, sub: s.sub }; }) : [],
      source: best ? best.kind : null,
      score: best ? Math.round(bestScore * 100) / 100 : null,
      headings: collectHeadings(stream),
      links: collectLinks(root)
    };
  }

  function codeFence(code) {
    let longest = 0;
    const runs = code.match(/`+/g) || [];
    for (const r of runs) longest = Math.max(longest, r.length);
    return '`'.repeat(Math.max(3, longest + 1));
  }

  function formatForCopy(steps, title, options) {
    const opts = options || {};
    const keepCode = opts.keepCode !== false;
    const lines = [];
    const head = cleanText(title || '');
    if (head) { lines.push(head); lines.push(''); }
    (steps || []).forEach(function (step, i) {
      const text = cleanText(step.text || '');
      lines.push((i + 1) + '.' + (text ? ' ' + text : ''));
      for (const sub of step.sub || []) lines.push('   - ' + cleanText(sub));
      if (keepCode) {
        for (const code of step.code || []) {
          const fence = codeFence(code);
          lines.push('   ' + fence);
          for (const line of String(code).split('\n')) lines.push(line ? '   ' + line : '');
          lines.push('   ' + fence);
        }
      }
      if (i < steps.length - 1) lines.push('');
    });
    return lines.join('\n');
  }

  return {
    parseHTML: parseHTML,
    extract: extract,
    formatForCopy: formatForCopy,
    stripStepPrefix: stripStepPrefix,
    cleanText: cleanText,
    cleanCode: cleanCode
  };
});
