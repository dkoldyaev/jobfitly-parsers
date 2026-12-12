#!/usr/bin/env node
// Turns a saved vacancy page into a fixture that is safe to publish:
// drops scripts (except JSON-LD), styles, media, tracking attributes, form values,
// query strings of links, and masks e-mail addresses and phone numbers.
// Elements of the page chrome the site marks as private for session recorders lose their text.
// Usage: node scripts/anonymize-fixture.mjs <input.html> <output.html> [--redact <text>]...
//   --redact  text to replace everywhere (the signed-in user's name, login, city); case is ignored
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const REMOVE = 'script:not([type="application/ld+json"]), style, noscript, iframe, svg, canvas, video, audio, picture, source, template, object, embed, link:not([rel="canonical"]), meta:not([name="description"]):not([property^="og:"]):not([charset])';
const KEEP_DATA_ATTRIBUTES = new Set(['data-testid', 'data-test', 'data-marker', 'data-qa']);
const URL_ATTRIBUTES = ['href', 'action'];
// Account menus live in the page chrome; job content may carry the same markers (Upwork masks the budget)
const CHROME = ['header', 'nav', 'aside', '[role="navigation"]', '[role="banner"]', '[class*="sidebar"]'];
const PRIVATE = CHROME.flatMap((c) => ['.rr-mask', '.rr-block', '.fs-mask', '.fs-exclude', '.hj-suppress', '[data-private]'].map((m) => `${c} ${m}`)).join(', ');
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+\d{1,3}[\s(.-]*\d{2,4}[\s).-]*\d{2,4}[\s.-]*\d{2,4}(?:[\s.-]*\d{2,4})?|\b8\s?\(\d{3}\)\s?\d{3}[\s-]?\d{2}[\s-]?\d{2})/g;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// State of the signed-in account that sites print next to the job
// and links to people's profiles (the signed-in freelancer's among them)
const ACCOUNT_STATE = [
  [/Available Connects:\s*\d+/g, 'Available Connects: 0'],
  [/freelancers\/~[0-9a-f]+/gi, 'freelancers/~000000000000000000'],
];

export function makeScrubber(redact = []) {
  // Longest first: a login that contains the surname must go whole
  const redactions = redact.filter(Boolean).sort((a, b) => b.length - a.length).map((text) => new RegExp(escapeRegExp(text), 'giu'));
  return (text) => {
    const masked = text.replace(EMAIL, 'person@example.com').replace(PHONE, '+0 000 000-00-00');
    const redacted = redactions.reduce((result, pattern) => result.replace(pattern, 'Jane Doe'), masked);
    return ACCOUNT_STATE.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), redacted);
  };
}

function stripUrl(value) {
  if (/^(javascript|data|mailto|tel):/i.test(value.trim())) return '#';
  const path = value.replace(/[?#].*$/s, '');
  // A long opaque path segment is a click or session token (ad redirects): keep the host only
  if (path.split('/').some((segment) => segment.length > 64)) return path.replace(/^(https?:\/\/[^/]+).*$/s, '$1/');
  return path;
}

export function anonymize(html, { redact = [] } = {}) {
  const scrubText = makeScrubber(redact);
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  doc.querySelectorAll(REMOVE).forEach((el) => el.remove());
  doc.querySelectorAll(PRIVATE).forEach((el) => { el.textContent = ''; });
  const walker = doc.createTreeWalker(doc, 0x80 /* comments */);
  const comments = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((c) => c.remove());

  for (const el of doc.querySelectorAll('*')) {
    for (const { name, value } of Array.from(el.attributes)) {
      if (name.startsWith('on') || name === 'style' || name === 'srcset' || name === 'src' || name === 'nonce' || name === 'integrity' || name === 'value' || name === 'placeholder') {
        el.removeAttribute(name);
      } else if (name.startsWith('data-') && !KEEP_DATA_ATTRIBUTES.has(name)) {
        el.removeAttribute(name);
      } else if (URL_ATTRIBUTES.includes(name) && !el.matches('link[rel="canonical"]')) {
        el.setAttribute(name, scrubText(stripUrl(value)));
      } else if (name === 'content' || name === 'title' || name === 'alt' || name === 'aria-label') {
        el.setAttribute(name, scrubText(value));
      }
    }
    if (el.matches('textarea')) el.textContent = '';
  }

  const textWalker = doc.createTreeWalker(doc.body ?? doc, 0x4 /* text */);
  while (textWalker.nextNode()) {
    const node = textWalker.currentNode;
    node.nodeValue = scrubText(node.nodeValue);
  }
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    script.textContent = scrubText(script.textContent);
  }
  const result = dom.serialize();
  dom.window.close();
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const redact = [];
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--redact') redact.push(args[++i]);
    else files.push(args[i]);
  }
  const [input, output] = files;
  if (!input || !output || redact.some((text) => !text)) {
    console.error('Usage: node scripts/anonymize-fixture.mjs <input.html> <output.html> [--redact <text>]...');
    process.exit(2);
  }
  fs.writeFileSync(output, anonymize(fs.readFileSync(input, 'utf8'), { redact }));
}
