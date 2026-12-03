'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const C = require('../assets/core.js');
const draft = () => ({
  format: 'research-hunter-draft', version: 1,
  groups: {
    AR_PHRASES: [{ term: 'البحث العلمي', sourceUrl: 'https://example.org/evidence', observedAt: '2026-12-03', note: 'مقترح "للمراجعة"؛ المسار C:\\research\\draft. هروب حرفي \\n ورابط https://example.org/a?x=1&y=2' }],
    AR_HASHTAGS: [{ term: '#البحث_العلمي', sourceUrl: '', observedAt: '', note: 'وسم مقترح' }],
    EN_PHRASES: [{ term: 'Rijāl al-Fajr', sourceUrl: '', observedAt: '', note: 'Unicode 25% v2.1 TCP/IP' }],
    EN_HASHTAGS: ['#Research']
  },
  accounts: [{ handle: 'research_demo', sourceUrl: 'https://example.org/account', observedAt: '2026-12-03', note: 'شاهد مقترح \\"' }],
  exclusions: ['إعلان', 'Unrelated movie']
});
const copy = (text, count = 3, newline = '\n') => text.split('\n').join('\\'.repeat(count) + ' \t' + newline);

test('plain structured JSON retains exactly its existing result and metadata', () => {
  const data = draft(), parsed = C.parseResponse(JSON.stringify(data, null, 2));
  assert.equal(parsed.copyCleanup, undefined);
  assert.equal(parsed.evidence[0].note, data.groups.AR_PHRASES[0].note);
  assert.equal(parsed.accounts[0].note, data.accounts[0].note);
  assert.deepEqual(parsed.exclusions, data.exclusions);
});

test('copied JSON accepts one or several trailing backslashes with LF, CRLF or CR', () => {
  const text = JSON.stringify(draft(), null, 2), expected = C.parseResponse(text);
  for (const count of [1, 2, 3]) for (const newline of ['\n', '\r\n', '\r']) {
    const { copyCleanup, ...actual } = C.parseResponse(copy(text, count, newline));
    assert.equal(copyCleanup, (text.split('\n').length - 1) * count);
    assert.deepEqual(actual, expected);
  }
});

test('fenced or introduced copied JSON keeps all four sections and escaped string values', () => {
  const text = JSON.stringify(draft(), null, 2), expected = C.parseResponse(text);
  for (const wrapped of ['```json\n' + copy(text) + '\n```', 'الإجابة:\n' + copy(text)]) {
    const { copyCleanup, ...actual } = C.parseResponse(wrapped);
    assert.ok(copyCleanup > 0); assert.deepEqual(actual, expected);
    assert.equal(actual.evidence[0].status, 'candidate');
  }
});

test('last-line copy escapes are accepted while the raw input remains unchanged', () => {
  const text = copy(JSON.stringify(draft(), null, 2)) + '\\\\\\  ';
  const original = text; assert.ok(C.parseResponse(text).copyCleanup > 0); assert.equal(text, original);
});

test('raw line escapes inside JSON strings and other malformed JSON stay rejected', () => {
  const text = JSON.stringify(draft(), null, 2);
  for (const invalid of [
    text.replace('البحث العلمي', 'البحث\\\nالعلمي'),
    text.replace('البحث العلمي', 'البحث\\q العلمي'),
    text.replace('"version": 1,', '"version": 1'),
    text.replace('"version": 1,', '"version": \\1,'),
    copy(text).slice(0, -1),
    copy(text) + '\nextra'
  ]) assert.throws(() => C.parseResponse(invalid), /إجابة JSON غير صالحة/);
});

test('copy cleanup cannot bypass structured content or size validation', () => {
  for (const change of [
    d => { d.version = 2; },
    d => { d.groups.AR_PHRASES[0].term = 'علم، تعليم'; },
    d => { d.groups.UNKNOWN = ['مصطلح']; },
    d => { d.groups.AR_PHRASES = Array(2001).fill('بحث'); },
    d => { d.exclusions = [12]; }
  ]) { const data = draft(); change(data); assert.throws(() => C.parseResponse(copy(JSON.stringify(data, null, 2)))); }
  assert.throws(() => C.parseResponse(' '.repeat(150001)), /طويلة/);
  const data = draft(); data.groups.AR_PHRASES[0].sourceUrl = 'javascript:alert(1)';
  const result = C.parseResponse(copy(JSON.stringify(data, null, 2)));
  assert.equal(result.evidence[0].sourceUrl, ''); assert.equal(result.invalid, 1);
});

test('generator prompt requests plain JSON without copied Markdown line escapes', () => {
  assert.ok(C.makePrompt({ ...C.defaultDraft(), topic: 'البحث العلمي' }).includes('دون تنسيق Markdown أو شرطات عكسية'));
});
