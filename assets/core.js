(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HunterCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const LIMIT = 50, SAVED_SESSIONS_LIMIT = 20, MAX_FILE_BYTES = 8 * 1024 * 1024;
  const SECTIONS = [
    { key: 'AR_PHRASES', label: 'عبارات عربية', suffix: 'عربي | عبارات', language: 'ar', symbol: 'ع', hashtag: false },
    { key: 'AR_HASHTAGS', label: 'هاشتاقات عربية', suffix: 'عربي | هاشتاقات', language: 'ar', symbol: '#', hashtag: true },
    { key: 'EN_PHRASES', label: 'عبارات إنجليزية', suffix: 'إنجليزي | عبارات', language: 'en', symbol: 'EN', hashtag: false },
    { key: 'EN_HASHTAGS', label: 'هاشتاقات إنجليزية', suffix: 'إنجليزي | هاشتاقات', language: 'en', symbol: '#', hashtag: true }
  ];
  const key = value => String(value).normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
  const unique = values => { const seen = new Set(); return values.filter(t => { const k = key(t); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
  const id = () => 'custom-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  const clone = value => JSON.parse(JSON.stringify(value));
  function parseTerms(value) {
    return unique(String(value).replace(/\\(?=[#,،])/g, '').split(/[,،;؛\n\r]+/u).map(t => t.replace(/^\s*(?:[-•*]\s+|[\d\u0660-\u0669]+[.)]\s+)/u, '').trim().replace(/^["“”`]+|["“”`]+$/gu, '').trim()).filter(Boolean));
  }
  function parseEditedTerms(raw, originalTerms = []) {
    const preserved = new Map((originalTerms || []).map(t => [key(t), t]));
    const collected = [];
    for (const line of String(raw || '').split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (preserved.has(key(trimmed)) && trimmed === preserved.get(key(trimmed))) collected.push(trimmed);
      else collected.push(...parseTerms(line));
    }
    return unique(collected);
  }
  const validHashtag = t => /^#(?=[\p{L}\p{N}_]*\p{L})[\p{L}\p{N}_]+$/u.test(t);
  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  }
  function sourceUrl(value) {
    if (!value) return '';
    let url; try { url = new URL(value); } catch { throw Error('رابط الشاهد غير صالح.'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000) throw Error('استخدم رابط شاهد آمنًا يبدأ بـ https:// دون بيانات دخول.');
    return url.href;
  }
  function parseAccounts(value) {
    if (typeof value === 'string' && /\s+(?:OR|AND|NOT)\s+/i.test(value)) throw Error('اكتب أسماء الحسابات فقط وافصل بينها بفاصلة؛ لا تضف معاملات البحث.');
    const items = Array.isArray(value) ? value : String(value || '').split(/[\s,،;؛]+/u).filter(Boolean);
    if (items.some(item => typeof item !== 'string')) throw Error('أسماء الحسابات يجب أن تكون نصوصًا.');
    const handles = unique(items.map(item => item.trim().replace(/^@/, ''))).filter(Boolean);
    if (handles.length > 10 || handles.some(h => !/^[a-zA-Z0-9_]{1,15}$/.test(h))) throw Error('أدخل حتى 10 أسماء حسابات صحيحة، دون روابط أو أوامر بحث؛ الاسم حتى 15 حرفًا إنجليزيًا أو رقمًا أو شرطة سفلية.');
    return handles;
  }
  function normalizeAccountSources(value) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > 30) throw Error('شواهد الحسابات غير صالحة.');
    const result = [];
    for (const a of value) {
      if (!a || typeof a.handle !== 'string') throw Error('بيانات الحساب غير صالحة.');
      const handle = parseAccounts([a.handle])[0]; if (!handle || result.some(x => key(x.handle) === key(handle))) continue;
      result.push({ handle, sourceUrl: sourceUrl(a.sourceUrl || ''), observedAt: validDate(a.observedAt) ? a.observedAt : '', note: String(a.note || '').slice(0, 1000) });
    }
    return result;
  }
  function normalizeReviews(value, terms) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > 8000) throw Error('قائمة مراجعات المصطلحات غير صالحة.');
    const available = new Map(terms.map(t => [key(t), t])), seen = new Set(), result = [];
    for (const item of value) {
      if (!item || typeof item.term !== 'string' || !['candidate', 'reviewed', 'excluded'].includes(item.status || 'candidate')) throw Error('بيانات مراجعة المصطلح غير صالحة.');
      const k = key(item.term); if (!available.has(k) || seen.has(k)) continue;
      if (item.checkedAt && !validDate(item.checkedAt)) throw Error('تاريخ المراجعة غير صالح.');
      if (item.note != null && (typeof item.note !== 'string' || item.note.length > 1000)) throw Error('ملاحظة المراجعة يجب ألا تتجاوز 1000 حرف.');
      result.push({ term: available.get(k), status: item.status || 'candidate', sourceUrl: sourceUrl(item.sourceUrl || ''), checkedAt: item.checkedAt || '', note: item.note || '' }); seen.add(k);
    }
    return result;
  }
  function activeTerms(category) {
    const excluded = new Set((category.reviews || []).filter(r => r.status === 'excluded').map(r => key(r.term)));
    return category.terms.filter(t => !excluded.has(key(t)));
  }
  const cleanText = term => String(term).replace(/["“”\\\r\n\u0000-\u001f\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/gu, ' ').replace(/\s+/gu, ' ').trim();
  function inspectTerm(term) {
    const reasons = [];
    if (term.length > 120) reasons.push('أطول من حد التصدير للإضافة');
    if (term.startsWith('#') && !validHashtag(term)) reasons.push('صياغة هاشتاق غير صحيحة');
    if (!cleanText(term)) reasons.push('عبارة غير صالحة للاستعلام بعد إزالة علامات التنصيص');
    if (/(?:^|\s)-?(?:from|to|since|until|lang|filter|is|url|list|near|within|min_faves|min_reposts|min_retweets|min_replies):/i.test(term)) reasons.push('أمر بحث داخل عبارة؛ استخدم حقول قالب البحث');
    if (/^@[a-zA-Z0-9_]{1,15}$/.test(term.trim())) reasons.push('اسم حساب داخل عبارة؛ ضعه في حقل الحسابات في قالب البحث');
    if (/https?:\/\//i.test(term)) reasons.push('رابط داخل عبارة؛ ضعه في حقل الشاهد');
    if (!term.startsWith('#') && [...term.trim()].length === 1) reasons.push('مصطلح من حرف واحد؛ قد يجلب نتائج غير مرتبطة');
    if (['أخبار', 'اخبار', 'تعليم', 'علوم', 'معلومات', 'news', 'education', 'information'].includes(key(term))) reasons.push('مصطلح واسع؛ راجع ملاءمته لهدفك');
    return reasons;
  }
  function qualityReport(category) {
    const reviews = new Map((category.reviews || []).map(r => [key(r.term), r]));
    const reviewed = category.terms.filter(t => reviews.get(key(t))?.status === 'reviewed').length;
    const excluded = category.terms.filter(t => reviews.get(key(t))?.status === 'excluded').length;
    return { total: category.terms.length, active: category.terms.length - excluded, reviewed, excluded, candidate: category.terms.length - excluded - reviewed, sourced: category.terms.filter(t => reviews.get(key(t))?.sourceUrl).length, alerts: category.terms.map(term => ({ term, reasons: inspectTerm(term) })).filter(item => item.reasons.length) };
  }
  function validateCategory(c) {
    if (!c || typeof c !== 'object' || typeof c.title !== 'string' || !c.title.trim() || c.title.length > 65) throw Error('اسم كل تصنيف مطلوب، وبحد أقصى 65 حرفًا.');
    if (!/^[a-z0-9-]{1,90}$/.test(c.id || '')) throw Error('معرّف التصنيف غير صالح.');
    if (!Array.isArray(c.terms) || !c.terms.length || c.terms.length > 2000 || c.terms.some(t => typeof t !== 'string' || !t.trim() || t.length > 500 || /[\r\n\u0000]/u.test(t))) throw Error('يجب أن يحتوي التصنيف من 1 إلى 2000 عبارة نصية، وبحد أقصى 500 حرف للعبارة.');
    if (c.description != null && (typeof c.description !== 'string' || c.description.length > 160)) throw Error('وصف التصنيف يجب ألا يتجاوز 160 حرفًا.');
    if (c.language != null && !['ar', 'en', 'mixed', 'both'].includes(c.language)) throw Error('لغة التصنيف غير صالحة.');
    if (c.symbol != null && (typeof c.symbol !== 'string' || c.symbol.length > 4)) throw Error('رمز التصنيف يجب ألا يتجاوز 4 أحرف.');
    const terms = unique(c.terms), reviews = normalizeReviews(c.reviews, terms);
    const accountSources = normalizeAccountSources(c.accountSources);
    const description = typeof c.description === 'string' ? c.description.trim() : '';
    const symbol = typeof c.symbol === 'string' ? c.symbol.trim() : '';
    return { id: c.id, title: c.title.trim(), description: description || c.title.trim(), symbol: symbol || 'ع', language: c.language === 'both' ? 'mixed' : c.language || 'mixed', terms, ...(reviews.length ? { reviews } : {}), ...(c.preset ? { preset: normalizeOptions(c.preset) } : {}), ...(accountSources.length ? { accountSources } : {}) };
  }
  function validateCategories(categories, allowEmpty = false) {
    if (!Array.isArray(categories) || categories.length > LIMIT || (!allowEmpty && !categories.length)) throw Error('المكتبة تدعم من 1 إلى 50 تصنيفًا.');
    const result = categories.map(validateCategory);
    if (new Set(result.map(c => c.id)).size !== result.length) throw Error('يوجد معرّف تصنيف مكرر داخل الملف.');
    return result;
  }
  function parseArchive(text) {
    if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw Error('حجم الملف أكبر من 8 ميغابايت.');
    let data; try { data = JSON.parse(text); } catch { throw Error('ملف JSON تالف أو غير صالح.'); }
    if (!data || !['research-hunter-categories', 'prompt-hunter-categories', 'research-hunter-web-backup', 'research-hunter-web-library'].includes(data.format)) throw Error('الملف ليس من ملفات الصياد المعتمدة.');
    const web = data.format.startsWith('research-hunter-web-');
    if (data.version !== (web ? 1 : 2)) throw Error('إصدار الملف غير مدعوم. استخدم تصنيفات الإصدار 2 أو ملفات Web الإصدار 1.');
    const categories = validateCategories(data.categories, web);
    return { format: data.format, categories, ...(data.format === 'research-hunter-web-backup' ? { state: validateState({ ...data.state, categories }) } : {}) };
  }
  async function readCategoryFiles(fileList) {
    const files = [...fileList];
    if (files.length > 20) throw Error('اختر حتى 20 ملفًا في عملية الدمج الواحدة.');
    const incoming = [];
    for (const file of files) {
      // Allow pending input and painting before processing the next local file.
      await new Promise(resolve => setTimeout(resolve, 0));
      try {
        if (file.size > MAX_FILE_BYTES) throw Error('أكبر من 8 ميغابايت');
        const archive = parseArchive(await file.text());
        incoming.push({ name: file.name, categories: archive.categories });
      } catch (error) { incoming.push({ name: file.name, error: error.message }); }
    }
    return incoming;
  }
  function mergeCategories(base, incoming, mode = 'merge') {
    const categories = clone(validateCategories(base, true)), targetIds = []; let merged = 0, duplicates = 0, renamed = 0;
    for (const raw of validateCategories(incoming, true)) {
      const c = clone(raw), existing = categories.find(e => key(e.title) === key(c.title) && (!e.language || !c.language || e.language === c.language));
      if (existing && mode === 'merge') {
        const all = [...existing.terms, ...c.terms]; existing.terms = unique(all); duplicates += all.length - existing.terms.length;
        const currentReviews = existing.reviews || [], reviewedKeys = new Set(currentReviews.map(r => key(r.term)));
        const reviews = [...currentReviews, ...(c.reviews || []).filter(r => !reviewedKeys.has(key(r.term)))];
        if (reviews.length) existing.reviews = normalizeReviews(reviews, existing.terms);
        if (!existing.preset && c.preset) existing.preset = clone(c.preset);
        if (c.accountSources?.length) existing.accountSources = normalizeAccountSources([...(existing.accountSources || []), ...c.accountSources].slice(0, 30));
        if (!targetIds.includes(existing.id)) targetIds.push(existing.id);
        merged++; continue;
      }
      const original = c.title; let n = 2;
      while (categories.some(e => key(e.title) === key(c.title))) { const tail = ` (${n++})`; c.title = original.slice(0, 65 - tail.length) + tail; }
      if (c.title !== original) renamed++;
      while (categories.some(e => e.id === c.id)) c.id = id();
      categories.push(c);
      if (!targetIds.includes(c.id)) targetIds.push(c.id);
    }
    return { categories: validateCategories(categories, true), merged, duplicates, renamed, targetIds };
  }
  function extractJsonBlock(text) {
    const trimmed = String(text).trim();
    const stripped = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    if (stripped.startsWith('{')) return stripped;
    const fenced = trimmed.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
    if (fenced) return fenced[1].trim();
    if (trimmed.includes('"research-hunter-draft"') && !/^(?:#{1,6}\s*)?(?:\[)?(?:AR_PHRASES|AR_HASHTAGS|EN_PHRASES|EN_HASHTAGS)(?:\])?\s*[:：-]?/im.test(trimmed)) {
      const start = trimmed.indexOf('{'), end = trimmed.lastIndexOf('}');
      if (start !== -1 && end > start) return trimmed.slice(start, end + 1);
    }
    return null;
  }
  function parseResponse(text) {
    if (String(text).length > 150000) throw Error('الإجابة طويلة جدًا؛ استخدم حتى 150 ألف حرف.');
    const jsonText = extractJsonBlock(text);
    if (jsonText !== null) return parseStructuredResponse(jsonText);
    const groups = Object.fromEntries(SECTIONS.map(s => [s.key, []])); let active = null, found = false, invalid = 0;
    for (const original of String(text).replace(/\r\n?/g, '\n').split('\n')) {
      const line = original.trim().replace(/^\*+|\*+$/g, '');
      if (/^```/.test(line) || !line) continue;
      const head = line.match(/^(?:#{1,6}\s*)?(?:\[)?(AR_PHRASES|AR_HASHTAGS|EN_PHRASES|EN_HASHTAGS)(?:\])?\s*[:：-]?\s*(.*)$/i);
      if (head) { active = head[1].toUpperCase(); found = true; if (head[2]) groups[active].push(head[2]); }
      else if (/^[A-Z][A-Z_]+\s*:/.test(line)) throw Error('قسم إضافي غير مدعوم في الإجابة النصية. استخدم صيغة JSON الجديدة للحسابات والشواهد، أو الأقسام الأربعة المعروفة فقط.');
      else if (active) groups[active].push(original);
    }
    if (!found) throw Error('لم نجد عناوين الأقسام. استخدم AR_PHRASES وAR_HASHTAGS وEN_PHRASES وEN_HASHTAGS، أو حرّر المجموعات يدويًا.');
    const result = Object.fromEntries(SECTIONS.map(s => [s.key, []]));
    for (const section of SECTIONS) for (const term of parseTerms(groups[section.key].join('\n'))) {
      if (term.startsWith('#') && !validHashtag(term)) { invalid++; continue; }
      result[section.language.toUpperCase() + (term.startsWith('#') ? '_HASHTAGS' : '_PHRASES')].push(term);
    }
    for (const s of SECTIONS) result[s.key] = unique(result[s.key]);
    return { groups: result, invalid, evidence: [], accounts: [], exclusions: [] };
  }
  function normalizeCopiedJsonSpacing(text) {
    // Rich-text copies can spell indentation as HTML whitespace entities.
    // Decode whitespace only, outside JSON strings; never interpret HTML.
    const whitespace = code => [9, 10, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279].includes(code) || (code >= 8192 && code <= 8202);
    let output = '', inString = false, escaped = false, replaced = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (inString) {
        output += char;
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') { inString = true; output += char; }
      else if (char === '&') {
        const entity = text.slice(i, i + 16).match(/^&(?:(nbsp|ensp|emsp|thinsp)|#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6}));/u);
        const code = entity ? entity[1] ? 32 : entity[2] ? parseInt(entity[2], 10) : parseInt(entity[3], 16) : -1;
        if (entity && whitespace(code)) { output += ' '; i += entity[0].length - 1; replaced++; }
        else output += char;
      } else if (char !== ' ' && char !== '\n' && char !== '\r' && char !== '\t' && whitespace(char.charCodeAt(0))) { output += ' '; replaced++; }
      else output += char;
    }
    return { text: output, replaced };
  }
  function removeCopiedLineEscapes(text) {
    // Some rich-text copies add Markdown line-break backslashes to JSON.
    // Only remove a trailing run outside strings; JSON escapes remain untouched.
    let output = '', inString = false, escaped = false, removed = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (inString) {
        output += char;
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') { inString = true; output += char; }
      else if (char === '\\') {
        let end = i + 1;
        while (text[end] === '\\') end++;
        let next = end;
        while (text[next] === ' ' || text[next] === '\t') next++;
        if (next === text.length || text[next] === '\r' || text[next] === '\n') {
          removed += end - i; i = end - 1;
        } else output += char;
      } else output += char;
    }
    return { text: output, removed };
  }
  function repairCopiedSourceUrls(text) {
    // Only repair sourceUrl values in a failed JSON parse. Never rewrite a
    // valid canonical HTTPS string or punctuation in terms, notes or keys.
    let output = '', copiedFrom = 0, start = -1, escaped = false;
    let lastStringEnd = 0, lastStringValue, repaired = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (start < 0) { if (char === '"') { start = i; escaped = false; } continue; }
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char !== '"') continue;
      const token = text.slice(start, i + 1); let value, replacement = token;
      try { value = JSON.parse(token); } catch { /* It may contain copied Markdown escapes. */ }
      const isSourceValue = lastStringValue === 'sourceUrl' && /^\s*:\s*$/u.test(text.slice(lastStringEnd, start));
      if (isSourceValue && /^"https/i.test(token) && !(typeof value === 'string' && /^https:\/\//i.test(value))) {
        const candidate = token.replace(/\\+([:._-])/gu, '$1');
        if (candidate !== token) {
          try {
            const decoded = JSON.parse(candidate);
            if (/^https:\/\//i.test(decoded)) { sourceUrl(decoded); replacement = candidate; repaired++; }
          } catch { /* Leave unsupported or unsafe values for strict validation. */ }
        }
      }
      output += text.slice(copiedFrom, start) + replacement;
      copiedFrom = i + 1; lastStringEnd = i + 1; lastStringValue = value; start = -1;
    }
    return { text: output + text.slice(copiedFrom), repaired };
  }
  function parseStructuredResponse(text) {
    let data, copyCleanup = 0, copyUrlCleanup = 0, copySpacingCleanup = 0;
    try { data = JSON.parse(text); }
    catch {
      const spacing = normalizeCopiedJsonSpacing(text);
      const cleaned = removeCopiedLineEscapes(spacing.text);
      const urls = repairCopiedSourceUrls(cleaned.text);
      try {
        if (!spacing.replaced && !cleaned.removed && !urls.repaired) throw Error();
        data = JSON.parse(urls.text); copyCleanup = cleaned.removed; copyUrlCleanup = urls.repaired; copySpacingCleanup = spacing.replaced;
      } catch { throw Error('إجابة JSON غير صالحة. اطلب من أداة الذكاء تصحيحها دون تغيير المحتوى.'); }
    }
    if (data.format !== 'research-hunter-draft' || data.version !== 1 || !data.groups || typeof data.groups !== 'object') throw Error('استخدم بنية research-hunter-draft الإصدار 1 كما في البرومبت.');
    const unexpected = Object.keys(data.groups).filter(name => !SECTIONS.some(s => s.key === name));
    if (unexpected.length) throw Error('مجموعات غير مدعومة في JSON: ' + unexpected.join('، ') + '. استخدم الأقسام الأربعة فقط، والحسابات والاستبعادات في حقولها المخصصة.');
    const groups = Object.fromEntries(SECTIONS.map(s => [s.key, []])), evidence = []; let invalid = 0;
    const safeSource = value => { try { return sourceUrl(value || ''); } catch { invalid++; return ''; } };
    for (const s of SECTIONS) {
      const items = data.groups[s.key] || [];
      if (!Array.isArray(items) || items.length > 2000) throw Error('كل مجموعة في الإجابة يجب أن تكون قائمة، حتى 2000 مصطلح.');
      for (const raw of items) {
        const item = typeof raw === 'string' ? { term: raw } : raw;
        if (!item || typeof item.term !== 'string' || item.term.length > 500 || /[\r\n\u0000]/u.test(item.term)) throw Error('مصطلح غير صالح في الإجابة.');
        const term = item.term.trim(); if (!term) continue;
        if (/[,،;؛]/u.test(term)) throw Error('مصطلح في JSON يحتوي فاصلة داخلية. اطلب إعادة صياغته دون فاصلة حتى لا ينقسم عند تحريره.');
        if (term.startsWith('#') && !validHashtag(term)) { invalid++; continue; }
        const section = s.language.toUpperCase() + (term.startsWith('#') ? '_HASHTAGS' : '_PHRASES'); groups[section].push(term);
        const url = safeSource(item.sourceUrl), checkedAt = validDate(item.observedAt) ? item.observedAt : '', note = String(item.note || '').trim().slice(0, 1000);
        if (item.observedAt && !checkedAt) invalid++;
        if (url || note || checkedAt) evidence.push({ term, status: 'candidate', sourceUrl: url, checkedAt, note });
      }
    }
    for (const s of SECTIONS) groups[s.key] = unique(groups[s.key]);
    if (!Object.values(groups).some(items => items.length)) throw Error('الإجابة لا تحتوي مصطلحات قابلة للاستخدام.');
    const accounts = [];
    if (data.accounts != null && (!Array.isArray(data.accounts) || data.accounts.length > 30)) throw Error('قائمة الحسابات المقترحة غير صالحة.');
    for (const item of data.accounts || []) {
      if (!item || typeof item.handle !== 'string') { invalid++; continue; }
      let handle; try { handle = parseAccounts([item.handle])[0]; } catch { invalid++; continue; }
      if (!handle || accounts.some(a => key(a.handle) === key(handle))) continue;
      accounts.push({ handle, sourceUrl: safeSource(item.sourceUrl), observedAt: validDate(item.observedAt) ? item.observedAt : '', note: String(item.note || '').slice(0, 1000) });
    }
    if (data.exclusions != null && (!Array.isArray(data.exclusions) || data.exclusions.some(t => typeof t !== 'string' || t.length > 120) || data.exclusions.length > 30)) throw Error('قائمة الاستبعادات المقترحة غير صالحة.');
    return { groups, evidence, accounts, exclusions: unique(data.exclusions || []), invalid, ...(copyCleanup ? { copyCleanup } : {}), ...(copyUrlCleanup ? { copyUrlCleanup } : {}), ...(copySpacingCleanup ? { copySpacingCleanup } : {}) };
  }
  function makePrompt(draft) {
    if (!draft.topic?.trim()) throw Error('اكتب موضوع البحث أولًا.');
    const wanted = SECTIONS.filter(s => (draft.language === 'both' || s.language === draft.language) && (draft.mode === 'both' || (draft.mode === 'hashtags') === s.hashtag));
    const example = { format: 'research-hunter-draft', version: 1, groups: Object.fromEntries(wanted.map(s => [s.key, [{ term: s.hashtag ? '#وسم_متخصص' : 'مصطلح متخصص', sourceUrl: '', observedAt: '', note: '' }]])), accounts: [], exclusions: [] };
    return [
      'أنت خبير في إعداد قوائم بحث دقيقة لمنصة X (تويتر)، ومهمتك توليد مصطلحات لأداة الصياد الباحث.',
      `الموضوع: ${draft.topic.trim()}`,
      `الهدف: ${{ posts: 'منشورات ذات صلة مباشرة', accounts: 'حسابات متخصصة تنشر بانتظام', both: 'حسابات ومنشورات متخصصة' }[draft.target] || 'منشورات متخصصة'}.`,
      `التفاصيل: ${draft.context?.trim() || 'لا توجد.'}`,
      `النطاق الجغرافي أو المهني: ${draft.scope?.trim() || 'حدده من السياق؛ لا تفترض نطاقًا غير مذكور.'}`,
      `الفترة المقصودة: ${draft.timeframe?.trim() || 'لم تُحدد؛ لا تدّعِ حداثة المعلومات دون تحقق.'}`,
      `موضوعات يجب تجنبها: ${draft.exclude?.trim() || 'لا توجد.'}`,
      `مستوى الدقة: ${{ high: 'دقيقة ومحددة؛ تجنب الكلمات العامة والملتبسة', balanced: 'متوازنة بين الدقة والشمول', wide: 'واسعة مع الالتزام بالموضوع' }[draft.precision] || 'متوازنة'}.`,
      `اقترح نحو ${Math.max(5, Math.min(100, Number(draft.count) || 20))} مصطلحًا لكل قسم، دون حشو لإكمال العدد.`, '',
      'اختبر صلة كل مصطلح بهدف البحث: تجنب الكلمات العامة والموضوعات المجاورة التي تجلب ضجيجًا. فضّل التسميات المتخصصة والاختصارات وتنويعات الكتابة المستخدمة فعلًا؛ لا تخترع تنويعات لمجرد زيادة العدد.',
      'افصل العبارات عن الوسوم. الهاشتاق يبدأ بـ # ولا يحتوي مسافات. لا تضع أوامر from: أو since: أو filter: أو روابط داخل term؛ تُبنى المرشحات في الموقع بصورة مستقلة.',
      'إذا كانت لديك قدرة بحث، ابحث عن شواهد مباشرة ذات صلة وسجّل رابط الشاهد وتاريخ الاطلاع YYYY-MM-DD في observedAt. إذا لم تبحث أو لم تجد دليلًا فاترك sourceUrl وobservedAt فارغين. لا تختلق مصدرًا أو حسابًا، ولا تدّعِ الرواج من مجرد وجود منشور واحد.',
      'الحسابات اختيارية: أضف فقط حسابًا أمكن التحقق من هويته وصلته بالموضوع، مع sourceUrl يثبت ذلك وسبب الصلة في note. لا تستخدم عدد المتابعين أو شارة التوثيق وحدهما للحكم على المصداقية. إن لم تتحقق فأعد accounts قائمة فارغة.',
      'كل عنصر في accounts يستخدم الحقول handle (اسم الحساب دون @)، sourceUrl (رابط الشاهد)، observedAt (تاريخ الاطلاع)، note (سبب الصلة). exclusions قائمة نصوص. لا تضع فاصلة داخل term الواحد لأن الفواصل تفصل المصطلحات عند تحريرها.',
      'اجعل exclusions اقتراحات لاستبعاد مصادر الضجيج فقط، دون استبعاد وجهات نظر مرتبطة بالبحث تلقائيًا. لا تكرر استبعادات تخرج الموضوع المقصود كله.',
      'أعد كائن JSON صالحًا واحدًا فقط بالبنية التالية. لا تضف مقدمات أو أقسامًا أخرى. استبدل المثال بمصطلحات فعلية، ولا تعِد الكلمات التوضيحية. جميع المصطلحات تظل مقترحات تحتاج مراجعة المستخدم مهما كانت الشواهد.',
      'ضع كائن JSON داخل كتلة شيفرة واحدة باللغة json ليظهر زر نسخ الكود. لا تضع نصًا قبل الكتلة أو بعدها، ولا تضف شرطات عكسية لتنسيق النص العادي. أبقِ محارف الهروب المطلوبة داخل القيم النصية فقط.',
      'اكتب روابط الشواهد بصيغتها المعتادة مثل https://example.org/path_name؛ لا تضف شرطة عكسية قبل النقطتين أو النقاط أو الشرطة السفلية في الرابط.',
      '```json\n' + JSON.stringify(example, null, 2) + '\n```'
    ].join('\n');
  }
  function collectTerms(categories, selected, extra = '') {
    const chosen = categories.filter(c => selected.includes(c.id)), all = [...chosen.flatMap(activeTerms), ...parseTerms(extra)];
    const terms = unique(all); return { terms, duplicates: all.length - terms.length, total: all.length, excluded: chosen.reduce((sum, c) => sum + c.terms.length - activeTerms(c).length, 0) };
  }
  const literal = term => {
    const text = cleanText(term);
    if (!text) throw Error('توجد عبارة فارغة بعد تنظيف علامات الاستعلام.');
    return validHashtag(text) ? text : '"' + text + '"';
  };
  function normalizeOptions(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('إعدادات البحث يجب أن تكون كائنًا صالحًا.');
    if (options.accounts == null && options.account && (typeof options.account !== 'string' || !/^@?[a-zA-Z0-9_]{1,15}$/.test(options.account))) throw Error('اسم حساب X غير صالح. استخدم حقل الحسابات لإضافة عدة أسماء.');
    const accounts = parseAccounts(options.accounts ?? options.account ?? '');
    const result = { batchSize: Number(options.batchSize ?? 8), language: options.language || 'all', type: options.type || 'latest', since: options.since || '', until: options.until || '', accounts, account: accounts.length === 1 ? accounts[0] : '', exclude: options.exclude || '', required: options.required || '', match: options.match || 'exact', noReplies: !!options.noReplies, noReposts: !!options.noReposts };
    if (!Number.isInteger(result.batchSize) || result.batchSize < 1 || result.batchSize > 20) throw Error('عدد عبارات الدفعة يجب أن يكون من 1 إلى 20.');
    if (!['all', 'ar', 'en'].includes(result.language) || !['latest', 'top', 'users', 'media', 'lists'].includes(result.type)) throw Error('إعدادات البحث غير صالحة.');
    for (const name of ['since', 'until']) if (result[name] && (!/^\d{4}-\d{2}-\d{2}$/.test(result[name]) || !Number.isFinite(Date.parse(result[name])) || new Date(result[name]).toISOString().slice(0, 10) !== result[name])) throw Error('أدخل تاريخًا صحيحًا.');
    if (result.since && result.until && result.since >= result.until) throw Error('تاريخ النهاية يجب أن يأتي بعد تاريخ البداية؛ يوم النهاية غير مشمول.');
    if (typeof result.exclude !== 'string' || result.exclude.length > 1000) throw Error('قائمة الاستبعاد طويلة جدًا.');
    if (typeof result.required !== 'string' || result.required.length > 500 || !['exact', 'words'].includes(result.match)) throw Error('إعدادات مطابقة العبارات أو الكلمات المطلوبة غير صالحة.');
    return result;
  }
  // Retain retired list data for faithful archive/session round-trips, while the
  // editable search form and applied presets always use a supported result tab.
  function editableOptions(options) {
    const result = normalizeOptions(options);
    if (result.type === 'lists') result.type = 'latest';
    return result;
  }
  function searchUrl(query, type = 'latest') {
    const params = new URLSearchParams({ q: query, src: 'typed_query' });
    if (type !== 'top') params.set('f', { latest: 'live', users: 'user', media: 'media', lists: 'list' }[type]);
    return 'https://x.com/search?' + params.toString();
  }
  function buildPlan(terms, rawOptions = {}) {
    const options = normalizeOptions(rawOptions);
    if (options.type === 'lists') {
      const listTerms = unique(terms);
      const batches = listTerms.map(term => {
        // Match X's native list discovery: one plain search phrase per round.
        const query = cleanText(term), url = searchUrl(query, 'lists');
        if (!query) throw Error('توجد عبارة فارغة بعد تنظيف علامات الاستعلام.');
        if (query.length > 380 || url.length > 3500) throw Error('إحدى عبارات البحث عن القوائم أطول من حد الجولة. اختصرها؛ لم تُحذف أي عبارة.');
        return { terms: [term], query, url };
      });
      return { options, terms: listTerms, batches };
    }
    const accountQuery = options.accounts.map(h => 'from:' + h).join(' OR ');
    const suffix = [options.language !== 'all' ? 'lang:' + options.language : '', options.accounts.length > 1 ? '(' + accountQuery + ')' : accountQuery, options.since ? 'since:' + options.since : '', options.until ? 'until:' + options.until : '', options.noReplies ? '-filter:replies' : '', options.noReposts ? '-filter:retweets' : '', ...parseTerms(options.required).map(literal), ...parseTerms(options.exclude).map(t => '-' + literal(t))].filter(Boolean).join(' ');
    const phrase = term => {
      if (options.match !== 'words' || validHashtag(term)) return literal(term);
      const parts = cleanText(term).split(/\s+/u).filter(Boolean);
      if (!parts.length) throw Error('توجد عبارة فارغة بعد تنظيف علامات الاستعلام.');
      return parts.length === 1 ? literal(parts[0]) : '(' + parts.map(literal).join(' ') + ')';
    };
    const makeQuery = batch => '(' + batch.map(phrase).join(' OR ') + ')' + (suffix ? ' ' + suffix : '');
    const batches = []; let current = [];
    for (const term of unique(terms)) {
      const next = [...current, term], query = makeQuery(next);
      if (next.length > options.batchSize || query.length > 380 || searchUrl(query, options.type).length > 3500) {
        if (current.length) batches.push(current);
        current = [term];
        const single = makeQuery(current);
        if (single.length > 380 || searchUrl(single, options.type).length > 3500) throw Error('إحدى العبارات مع مرشحات البحث أطول من حد الدفعة. اختصرها أو قلّل الاستبعادات. لم تُحذف أي عبارة.');
      } else current = next;
    }
    if (current.length) batches.push(current);
    return { options, terms: unique(terms), batches: batches.map(batch => ({ terms: batch, query: makeQuery(batch), url: searchUrl(makeQuery(batch), options.type) })) };
  }
  function countActiveFilters(options = {}, extra = '') {
    if (options.type === 'lists') return String(extra || '').trim() ? 1 : 0;
    let count = 0;
    const rawAccounts = Array.isArray(options.accounts) ? options.accounts.filter(Boolean).length : String(options.accounts ?? options.account ?? '').trim() ? 1 : 0;
    if (options.since) count++;
    if (options.until) count++;
    if (rawAccounts) count++;
    if (String(options.exclude || '').trim()) count++;
    if (String(options.required || '').trim()) count++;
    if (options.match === 'words') count++;
    if (options.noReplies) count++;
    if (options.noReposts) count++;
    if (String(extra || '').trim()) count++;
    return count;
  }
  function isSessionStale(session, plan) {
    if (!session || !plan) return false;
    if (session.terms.length !== plan.terms.length || session.terms.some((t, i) => t !== plan.terms[i])) return true;
    return JSON.stringify(session.options) !== JSON.stringify(plan.options);
  }
  const defaultDraft = () => ({ topic: '', context: '', scope: '', timeframe: '', exclude: '', language: 'both', mode: 'both', target: 'both', precision: 'high', count: '20', prompt: '', reply: '', evidence: [], accounts: [], exclusions: [], selectedAccounts: [], useExclusions: false, groups: Object.fromEntries(SECTIONS.map(s => [s.key, { title: '', description: '', terms: '', include: true }])) });
  function validateDraft(d) {
    const base = defaultDraft(); if (d == null) return base;
    if (typeof d !== 'object' || Array.isArray(d)) throw Error('مسودة المولّد غير صالحة.');
    for (const name of ['topic', 'context', 'scope', 'timeframe', 'exclude', 'language', 'mode', 'target', 'precision', 'count', 'prompt', 'reply']) if (typeof d[name] === 'string') base[name] = d[name].slice(0, name === 'reply' ? 150000 : name === 'prompt' ? 20000 : 10000);
    for (const s of SECTIONS) if (d.groups?.[s.key]) { const g = d.groups[s.key]; base.groups[s.key] = { title: typeof g.title === 'string' ? g.title.slice(0, 65) : '', description: typeof g.description === 'string' ? g.description.slice(0, 160) : '', terms: typeof g.terms === 'string' ? g.terms.slice(0, 150000) : '', include: g.include !== false }; }
    const terms = SECTIONS.flatMap(s => parseTerms(base.groups[s.key].terms));
    base.evidence = normalizeReviews(d.evidence, terms);
    base.accounts = normalizeAccountSources(d.accounts);
    base.selectedAccounts = Array.isArray(d.selectedAccounts) ? unique(d.selectedAccounts.filter(h => base.accounts.some(a => a.handle === h))).slice(0, 10) : [];
    base.exclusions = Array.isArray(d.exclusions) ? unique(d.exclusions.filter(t => typeof t === 'string' && t.length <= 120)).slice(0, 30) : [];
    base.useExclusions = !!d.useExclusions;
    return base;
  }
  function validateSession(value) {
    if (value == null) return null;
    if (typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.terms) || value.terms.length > 100000 || value.terms.some(t => typeof t !== 'string' || t.length > 500)) throw Error('جولة البحث المحفوظة غير صالحة.');
    const plan = buildPlan(value.terms, value.options);
    if (!Number.isInteger(value.index) || value.index < 0 || value.index >= plan.batches.length) throw Error('موضع الجولة المحفوظة غير صالح.');
    let opened = [];
    if (value.opened != null) {
      if (!Array.isArray(value.opened) || value.opened.length > plan.batches.length || value.opened.some(i => !Number.isInteger(i) || i < 0 || i >= plan.batches.length)) throw Error('قائمة الجولات المفتوحة غير صالحة.');
      opened = [...new Set(value.opened)].sort((a, b) => a - b);
    }
    return { terms: plan.terms, options: plan.options, index: value.index, startedAt: typeof value.startedAt === 'string' ? value.startedAt : '', ...(opened.length ? { opened } : {}) };
  }
  function validateSavedSession(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('بيانات الجلسة المحفوظة غير صالحة.');
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 65) throw Error('اسم الجلسة المحفوظة مطلوب، وبحد أقصى 65 حرفًا.');
    if (value.id != null && (typeof value.id !== 'string' || !/^[a-z0-9-]{1,90}$/.test(value.id))) throw Error('معرّف الجلسة المحفوظة غير صالح.');
    if (value.savedAt != null && (typeof value.savedAt !== 'string' || !Number.isFinite(Date.parse(value.savedAt)))) throw Error('تاريخ حفظ الجلسة غير صالح.');
    const session = validateSession(value);
    if (!session) throw Error('بيانات الجلسة المحفوظة غير صالحة.');
    return { id: value.id || id(), name: value.name.trim(), ...session, savedAt: value.savedAt ? new Date(value.savedAt).toISOString() : new Date().toISOString() };
  }
  function validateSavedSessions(value) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > SAVED_SESSIONS_LIMIT) throw Error(`يمكن حفظ حتى ${SAVED_SESSIONS_LIMIT} جلسة بحث.`);
    const result = value.map(validateSavedSession);
    if (new Set(result.map(s => s.id)).size !== result.length) throw Error('يوجد معرّف جلسة محفوظة مكرر.');
    return result;
  }
  function validateSamples(value) {
    if (value != null && (!Array.isArray(value) || value.length > 100)) throw Error('سجل مراجعات النتائج يجب ألا يتجاوز 100 عينة.');
    return Array.isArray(value) ? value.map(validateSample) : [];
  }
  function validateState(state) {
    if (!state || typeof state !== 'object' || state.version !== 1) throw Error('نسخة بيانات Web غير مدعومة.');
    const categories = validateCategories(state.categories, true), ids = new Set(categories.map(c => c.id));
    const selected = Array.isArray(state.selected) ? [...new Set(state.selected.filter(x => ids.has(x)))] : [];
    const exportSelected = Array.isArray(state.exportSelected) ? [...new Set(state.exportSelected.filter(x => ids.has(x)))] : [];
    const options = normalizeOptions(state.options), session = validateSession(state.session), savedSessions = validateSavedSessions(state.savedSessions), samples = validateSamples(state.samples);
    return { version: 1, categories, selected, exportSelected, options, extra: typeof state.extra === 'string' ? state.extra.slice(0, 150000) : '', draft: validateDraft(state.draft), session, savedSessions, samples };
  }
  // Only local reads use this repair path. Imports and normal saves stay strict.
  function repairStoredState(raw) {
    if (!raw || typeof raw !== 'object' || raw.version !== 1) throw Error('نسخة بيانات Web غير مدعومة.');
    validateCategories(raw.categories, true);
    const repaired = { ...raw }, repairs = [];
    const component = (field, label, validate, fallback) => { try { repaired[field] = validate(raw[field]); } catch { repaired[field] = fallback(); repairs.push(label); } };
    component('options', 'مرشحات البحث', normalizeOptions, () => normalizeOptions());
    try { repaired.session = validateSession(raw.session); }
    catch {
      if (raw.session && typeof raw.session === 'object' && !Array.isArray(raw.session) && raw.session.opened != null) {
        try { repaired.session = validateSession({ ...raw.session, opened: undefined }); repairs.push('علامات فتح الجولات'); }
        catch { repaired.session = null; repairs.push('الجولة المحفوظة'); }
      } else { repaired.session = null; repairs.push('الجولة المحفوظة'); }
    }
    if (Array.isArray(raw.savedSessions) && raw.savedSessions.length <= SAVED_SESSIONS_LIMIT) {
      repaired.savedSessions = []; let invalid = 0; const seenIds = new Set();
      for (const item of raw.savedSessions) try {
        const valid = validateSavedSession(item);
        if (seenIds.has(valid.id)) { invalid++; continue; }
        seenIds.add(valid.id); repaired.savedSessions.push(valid);
      } catch { invalid++; }
      if (invalid) repairs.push(`${invalid} من الجلسات المحفوظة`);
    } else component('savedSessions', 'الجلسات المحفوظة', validateSavedSessions, () => []);
    try { repaired.draft = validateDraft(raw.draft); }
    catch {
      const d = raw.draft && typeof raw.draft === 'object' && !Array.isArray(raw.draft) ? raw.draft : {};
      const draft = validateDraft({ ...d, evidence: [], accounts: [], selectedAccounts: [] });
      const terms = SECTIONS.flatMap(s => parseTerms(draft.groups[s.key].terms));
      try { draft.evidence = normalizeReviews(d.evidence, terms); } catch { repairs.push('شواهد المسودة'); }
      try { draft.accounts = normalizeAccountSources(d.accounts); } catch { repairs.push('حسابات المسودة'); }
      draft.selectedAccounts = Array.isArray(d.selectedAccounts) ? unique(d.selectedAccounts.filter(h => draft.accounts.some(a => a.handle === h))).slice(0, 10) : [];
      repaired.draft = draft;
      if (!repairs.some(label => label.includes('المسودة'))) repairs.push('مسودة المولّد');
    }
    if (Array.isArray(raw.samples) && raw.samples.length <= 100) {
      repaired.samples = []; let invalid = 0;
      for (const sample of raw.samples) try { repaired.samples.push(validateSample(sample)); } catch { invalid++; }
      if (invalid) repairs.push(`${invalid} من سجلات العينات`);
    } else component('samples', 'سجل العينات', validateSamples, () => []);
    return { state: validateState(repaired), repairs };
  }
  function bulkUpdateReviews(category, targetTerms, status, checkedAt = '') {
    if (!['candidate', 'reviewed', 'excluded'].includes(status)) throw Error('حالة المراجعة غير صالحة.');
    if (checkedAt && !validDate(checkedAt)) throw Error('تاريخ المراجعة غير صالح.');
    const targetKeys = new Set((targetTerms || []).map(key));
    const existing = new Map((category.reviews || []).map(r => [key(r.term), r]));
    let updatedCount = 0;
    const reviews = [];
    for (const term of category.terms) {
      const k = key(term), prev = existing.get(k);
      if (targetKeys.has(k)) {
        const nextCheckedAt = status === 'candidate' ? (prev?.checkedAt || '') : (prev?.checkedAt || checkedAt);
        const next = { term, status, sourceUrl: prev?.sourceUrl || '', checkedAt: nextCheckedAt, note: prev?.note || '' };
        if (!prev || prev.status !== status || prev.checkedAt !== nextCheckedAt) updatedCount++;
        if (next.status !== 'candidate' || next.sourceUrl || next.checkedAt || next.note) reviews.push(next);
      } else if (prev) {
        reviews.push(prev);
      }
    }
    return { category: validateCategory({ ...category, reviews }), updatedCount };
  }
  function analyzeLibraryOverlap(categories) {
    const map = new Map(), activeKeys = new Set(), alertKeys = new Set();
    let totalRawTerms = 0;
    for (const c of categories) {
      const reviews = new Map((c.reviews || []).map(r => [key(r.term), r]));
      totalRawTerms += c.terms.length;
      for (const term of c.terms) {
        const k = key(term), status = reviews.get(k)?.status || 'candidate';
        if (status !== 'excluded') activeKeys.add(k);
        if (inspectTerm(term).length) alertKeys.add(k);
        if (!map.has(k)) map.set(k, { term, key: k, categories: [] });
        map.get(k).categories.push({ id: c.id, title: c.title, status });
      }
    }
    const overlaps = [...map.values()].filter(item => item.categories.length > 1).map(item => {
      const hasExcluded = item.categories.some(x => x.status === 'excluded');
      const hasActive = item.categories.some(x => x.status !== 'excluded');
      return { ...item, conflict: hasExcluded && hasActive };
    }).sort((a, b) => Number(b.conflict) - Number(a.conflict) || b.categories.length - a.categories.length);
    return { totalRawTerms, uniqueTerms: map.size, uniqueActiveTerms: activeKeys.size, overlaps, conflictCount: overlaps.filter(x => x.conflict).length, alertTermsCount: alertKeys.size };
  }
  function summarizeSamples(samples) {
    const groups = new Map();
    for (const s of samples || []) {
      const k = key(s.label);
      if (!groups.has(k)) groups.set(k, { label: s.label, key: k, entries: 0, reviewed: 0, relevant: 0, latestAt: s.recordedAt || '' });
      const g = groups.get(k);
      g.entries++;
      g.reviewed += s.reviewed;
      g.relevant += s.relevant;
      if (s.recordedAt && (!g.latestAt || s.recordedAt > g.latestAt)) g.latestAt = s.recordedAt;
    }
    return [...groups.values()].map(g => ({ ...g, percentage: Math.round((g.relevant / g.reviewed) * 100) })).sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  }
  function samplesSummaryCSV(summary) {
    return '\ufeff' + [['التجربة', 'عدد العينات', 'إجمالي المراجع', 'إجمالي الملائم', 'النسبة المجمّعة', 'آخر تسجيل'], ...summary.map(g => [g.label, g.entries, g.reviewed, g.relevant, g.percentage + '%', g.latestAt])].map(row => row.map(csvCell).join(',')).join('\r\n');
  }
  function categoryArchive(categories, selectedIds) {
    const wanted = selectedIds === undefined ? null : new Set(selectedIds);
    const selection = wanted ? categories.filter(c => wanted.has(c.id)) : categories;
    if (wanted && !selection.length) throw Error('حدّد بعض التصنيفات أو الكل لتصدير المكتبة.');
    const valid = validateCategories(selection).map(c => {
      const terms = activeTerms(c); if (!terms.length) throw Error(`تصنيف «${c.title}» لا يحتوي عبارات فعّالة للتصدير. راجع المستبعدات أولًا.`);
      const { reviews, preset, accountSources, ...legacy } = c; return { ...legacy, terms };
    });
    if (valid.some(c => c.terms.some(t => t.length > 120))) throw Error('للتوافق مع الإضافة، اختصر العبارات التي تتجاوز 120 حرفًا قبل تصدير التصنيفات. النسخة الكاملة تحفظها دون اختصار.');
    return { format: 'research-hunter-categories', version: 2, exportedAt: new Date().toISOString(), categories: valid };
  }
  function backupArchive(state) { const valid = validateState(state), { categories, ...settings } = valid; return { format: 'research-hunter-web-backup', version: 1, exportedAt: new Date().toISOString(), categories, state: settings }; }
  function safetyBackup(state, fallbackOptions, rawStorage = null) {
    const recoveryData = {}; let options;
    try { options = normalizeOptions(state.options); }
    catch { options = normalizeOptions(fallbackOptions); recoveryData.pendingOptions = clone(state.options); }
    const archive = backupArchive({ ...state, options });
    if (rawStorage) recoveryData.rawStorage = clone(rawStorage);
    if (Object.keys(recoveryData).length) archive.recoveryData = recoveryData;
    return archive;
  }
  function webLibraryArchive(categories, selectedIds) {
    const chosen = categories.filter(c => selectedIds.includes(c.id));
    if (!chosen.length) throw Error('حدّد بعض التصنيفات أو الكل لتصدير المكتبة.');
    return { format: 'research-hunter-web-library', version: 1, exportedAt: new Date().toISOString(), categories: validateCategories(chosen) };
  }
  function validateSample(sample) {
    if (!sample || !Number.isInteger(sample.reviewed) || sample.reviewed < 1 || sample.reviewed > 10000 || !Number.isInteger(sample.relevant) || sample.relevant < 0 || sample.relevant > sample.reviewed) throw Error('أدخل عدد النتائج التي راجعتها وعدد الملائم منها؛ الملائم لا يتجاوز العدد الكلي للعينة.');
    if (typeof sample.label !== 'string' || !sample.label.trim() || sample.label.length > 65 || typeof sample.query !== 'string' || sample.query.length > 2000) throw Error('اسم تجربة المراجعة أو الاستعلام غير صالح.');
    if (sample.recordedAt != null && (typeof sample.recordedAt !== 'string' || !Number.isFinite(Date.parse(sample.recordedAt)))) throw Error('تاريخ سجل المراجعة غير صالح.');
    return { id: typeof sample.id === 'string' ? sample.id.slice(0, 90) : id(), label: sample.label.trim(), reviewed: sample.reviewed, relevant: sample.relevant, query: sample.query, type: ['top', 'latest', 'users', 'media', 'lists'].includes(sample.type) ? sample.type : 'latest', recordedAt: sample.recordedAt ? new Date(sample.recordedAt).toISOString() : new Date().toISOString(), note: String(sample.note || '').slice(0, 1000) };
  }
  function csvCell(value) {
    let text = String(value ?? ''); if (/^[\s]*[=+\-@]/u.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function planCSV(plan) {
    return '\ufeff' + [['الدفعة', 'الاستعلام', 'الرابط', 'عدد العبارات'], ...plan.batches.map((b, i) => [i + 1, b.query, b.url, b.terms.length])].map(row => row.map(csvCell).join(',')).join('\r\n');
  }
  class StorageManager {
    constructor(storage, name = 'research-hunter-web.v1') { this.storage = storage; this.name = name; }
    read() {
      let primary, backup;
      try { primary = this.storage.getItem(this.name); backup = this.storage.getItem(this.name + '.previous'); }
      catch { return { state: null, warning: 'التخزين المحلي غير متاح. ستبقى التغييرات لهذه الجلسة؛ نزّل نسخة احتياطية.' }; }
      if (!primary && !backup) return { state: null, warning: '' };
      for (const [text, recovered] of [[primary, false], [backup, true]]) if (text) try {
        const raw = JSON.parse(text); let candidate;
        try { candidate = { state: validateState(raw), repairs: [] }; } catch { candidate = repairStoredState(raw); }
        const originals = [];
        if (recovered && primary) originals.push(primary);
        if (candidate.repairs.length) originals.push(text);
        const protectedOriginals = this.protectOriginals(originals);
        const warning = [recovered ? 'استُعيدت اللقطة السابقة السليمة.' : '', candidate.repairs.length ? 'احتُفظ بالمكتبة وأُصلح الجزء غير الصالح: ' + candidate.repairs.join('، ') + '.' : '', originals.length ? protectedOriginals ? 'حُفظ أصل البيانات في سجل الاستعادة؛ يتضمنه تنزيل البيانات الخام.' : 'تعذر حفظ أصل البيانات بأمان؛ الحفظ متوقف. نزّل نسخة كاملة والبيانات الخام قبل الاستعادة.' : ''].filter(Boolean).join(' ');
        return { ...candidate, recovered, blocked: !protectedOriginals, warning };
      } catch { /* A damaged library never gets partially accepted. Try the previous snapshot. */ }
      return { state: null, blocked: true, warning: 'تعذرت قراءة البيانات المحفوظة. لن نستبدلها تلقائيًا. نزّل البيانات الخام للاستعادة أو استورد نسخة سليمة.' };
    }
    protectOriginals(originals) {
      if (!originals.length) return true;
      try {
        const existing = this.storage.getItem(this.name + '.recovery'), records = existing ? JSON.parse(existing) : [];
        if (!Array.isArray(records) || records.some(r => !r || typeof r.raw !== 'string')) return false;
        let changed = false;
        for (const raw of new Set(originals)) if (!records.some(r => r.raw === raw)) { records.push({ recordedAt: new Date().toISOString(), raw }); changed = true; }
        if (changed) this.storage.setItem(this.name + '.recovery', JSON.stringify(records));
        return true;
      } catch { return false; }
    }
    save(state) {
      try {
        const serialized = JSON.stringify(validateState(state));
        const old = this.storage.getItem(this.name);
        if (old === serialized) return { ok: true };
        let validOld = false; if (old) try { validateState(JSON.parse(old)); validOld = true; } catch { /* Never replace a valid snapshot with damaged input. */ }
        this.storage.setItem(this.name, serialized);
        if (validOld) try { this.storage.setItem(this.name + '.previous', old); } catch { return { ok: true, warning: 'حُفظت المكتبة الحالية، لكن تعذر تحديث اللقطة السابقة. نزّل نسخة احتياطية؛ لم تُحذف اللقطة القديمة.' }; }
        return { ok: true };
      } catch { return { ok: false, warning: 'تعذر حفظ التغييرات على هذا الجهاز. نزّل نسخة احتياطية قبل إغلاق الصفحة.' }; }
    }
    previous() { const value = this.storage.getItem(this.name + '.previous'); if (!value) throw Error('لا توجد نسخة محلية سابقة بعد.'); return validateState(JSON.parse(value)); }
    raw() { return { current: this.storage.getItem(this.name), previous: this.storage.getItem(this.name + '.previous'), recovery: this.storage.getItem(this.name + '.recovery') }; }
  }
  function openSearchTab(open, url) {
    if (typeof url !== 'string' || !url.startsWith('https://x.com/search?')) throw Error('رابط البحث غير صالح.');
    let ref;
    try { ref = open(url, '_blank'); } catch { return false; }
    if (!ref) return false;
    // Navigate in window.open itself. X may isolate the returned window immediately.
    // Never read or write its location, closed state, or focus after opening it.
    try { ref.opener = null; } catch { /* A severed COOP reference is already isolated. */ }
    return true;
  }
  class XTab {
    constructor(open) { this.open = open; }
    navigate(url) { return openSearchTab(this.open, url); }
  }
  return { LIMIT, SAVED_SESSIONS_LIMIT, MAX_FILE_BYTES, SECTIONS, key, unique, id, clone, parseTerms, parseEditedTerms, validHashtag, validDate, sourceUrl, parseAccounts, normalizeAccountSources, normalizeReviews, activeTerms, inspectTerm, qualityReport, bulkUpdateReviews, analyzeLibraryOverlap, validateCategory, validateCategories, parseArchive, readCategoryFiles, mergeCategories, parseResponse, makePrompt, collectTerms, literal, normalizeOptions, editableOptions, searchUrl, buildPlan, countActiveFilters, isSessionStale, defaultDraft, validateSavedSession, validateSavedSessions, validateState, categoryArchive, webLibraryArchive, backupArchive, safetyBackup, validateSample, summarizeSamples, samplesSummaryCSV, csvCell, planCSV, StorageManager, XTab };
});
