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

const escapeSource = (text, url, count) => text.replace(JSON.stringify(url), JSON.stringify(url).replace(/[:._-]/g, char => '\\'.repeat(count) + char));
const withoutCleanup = ({ copyCleanup, copyUrlCleanup, ...result }) => result;

test('copied HTTPS evidence punctuation accepts single and triple escapes without line escapes', () => {
  const data = draft(), url = 'https://www.example.org/path_name/video-id?x=1';
  data.groups.AR_PHRASES[0].sourceUrl = url;
  const clean = JSON.stringify(data, null, 2), expected = C.parseResponse(clean);
  for (const count of [1, 3]) {
    const result = C.parseResponse(escapeSource(clean, url, count));
    assert.equal(result.copyCleanup, undefined); assert.equal(result.copyUrlCleanup, 1);
    assert.deepEqual(withoutCleanup(result), expected);
  }
});

test('copied line escapes combine with double URL escapes and mixed triple underscores', () => {
  const data = draft(), url = 'https://www.example.org/path_name/video-id';
  data.groups.AR_PHRASES[0].sourceUrl = url;
  data.accounts[0].sourceUrl = 'https://accounts.example.org/research_demo';
  const clean = JSON.stringify(data, null, 2), expected = C.parseResponse(clean);
  let raw = escapeSource(clean, url, 2);
  raw = escapeSource(raw, data.accounts[0].sourceUrl, 2).replace(/\\\\_/g, '\\\\\\_');
  const result = C.parseResponse(copy(raw, 3, '\r\n'));
  assert.equal(result.copyUrlCleanup, 2); assert.ok(result.copyCleanup > 0);
  assert.deepEqual(withoutCleanup(result), expected);
  assert.equal(result.evidence[0].status, 'candidate');
});

test('valid HTTPS URL strings keep literal backslashes and percent encoding during line cleanup', () => {
  const data = draft(); data.groups.AR_PHRASES[0].sourceUrl = 'https://example.org/path_name?q=\\_literal&encoded=%5C_';
  const clean = JSON.stringify(data, null, 2), expected = C.parseResponse(clean);
  const result = C.parseResponse(copy(clean));
  assert.equal(result.copyUrlCleanup, undefined); assert.deepEqual(withoutCleanup(result), expected);
});

test('valid JSON is never rewritten to guess the intent of an invalid URL', () => {
  const data = draft(); data.groups.AR_PHRASES[0].sourceUrl = 'https\\://www\\.example.org/path\\_name';
  const result = C.parseResponse(JSON.stringify(data));
  assert.equal(result.copyUrlCleanup, undefined); assert.equal(result.copyCleanup, undefined);
  assert.equal(result.evidence[0].sourceUrl, ''); assert.equal(result.invalid, 1);
});

test('URL cleanup cannot repair punctuation in notes, terms, exclusions or other fields', () => {
  const clean = JSON.stringify(draft(), null, 2);
  for (const raw of [
    clean.replace('البحث العلمي', 'البحث\\_العلمي'),
    clean.replace('Unicode 25%', 'Unicode\\. 25%'),
    clean.replace('Unrelated movie', 'Unrelated\\: movie'),
    clean.replace('research_demo', 'research\\_demo')
  ]) assert.throws(() => C.parseResponse(copy(raw)), /إجابة JSON غير صالحة/);
});

test('only sourceUrl properties are eligible, including escaped JSON keys and fenced replies', () => {
  const data = draft(), url = 'https://www.example.org/path_name'; data.groups.AR_PHRASES[0].sourceUrl = url;
  const clean = JSON.stringify(data, null, 2), raw = escapeSource(clean, url, 1).replace('"sourceUrl"', '"source\\u0055rl"');
  const result = C.parseResponse('```json\n' + copy(raw) + '\n```');
  assert.equal(result.copyUrlCleanup, 1); assert.deepEqual(withoutCleanup(result), C.parseResponse(clean));
  const other = escapeSource(clean.replace('"sourceUrl"', '"otherUrl"'), url, 1);
  assert.throws(() => C.parseResponse(other), /إجابة JSON غير صالحة/);
});

test('URL cleanup retains HTTPS credential and length restrictions and never guesses structure', () => {
  const data = draft(), clean = JSON.stringify(data, null, 2), original = data.groups.AR_PHRASES[0].sourceUrl;
  for (const url of ['javascript:alert(1)', 'http://example.org/path_name', 'https://user:pass@example.org/path_name', 'https://example.org/' + 'a'.repeat(2100)]) {
    const raw = clean.replace(JSON.stringify(original), JSON.stringify(url).replace(/[:._]/g, char => '\\' + char));
    assert.throws(() => C.parseResponse(raw), /إجابة JSON غير صالحة/);
  }
  const raw = escapeSource(clean, original, 1).replace('"version": 1,', '"version": 1');
  assert.throws(() => C.parseResponse(raw), /إجابة JSON غير صالحة/);
  const p = C.makePrompt({ ...C.defaultDraft(), topic: 'البحث العلمي' });
  assert.ok(p.includes('https://example.org/path_name'));
});
