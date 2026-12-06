#!/usr/bin/env node
/* Ruscha lug'atda (src/lib/i18n-ru.ts) yo'q interfeys matnlarini ko'rsatadi: npm run i18n:check
   TypeScript AST orqali JSX matnlari va satrlar yig'iladi (className, import, solishtirish va h.k. tashlab ketiladi). */
const ts = require(process.cwd() + '/node_modules/typescript');
const fs = require('fs'), path = require('path');
const out = new Map();
const SKIP_ATTR = new Set(['className','key','id','type','role','inputMode','variant','size','icon','to','href','autoComplete','htmlFor','name','accept','capture','tone','pattern','enterKeyHint','rel','target','lang','dir','method','src','mode','tabIndex','align','kind','triggerIcon','triggerDot','theme','loading']);
const SKIP_CALL = /^(api|apiBlob|download|localStorage\.\w+|sessionStorage\.\w+|document\.\w+|\w+\.querySelector(All)?|\w+\.getItem|\w+\.setItem|\w+\.removeItem|\w+\.addEventListener|\w+\.removeEventListener|\w+\.classList\.\w+|\w+\.setAttribute|\w+\.getAttribute|\w+\.startsWith|\w+\.endsWith|\w+\.includes|\w+\.split|\w+\.join|\w+\.replace|\w+\.padStart|new RegExp|RegExp|matchMedia|\w+\.matchMedia|require|import|console\.\w+|nav|navigate|setParams|\w+\.postMessage|\w+\.dispatchEvent|beep|Intl\.\w+|\w+\.toLocaleString|\w+\.has|\w+\.get|\w+\.delete|setFilter|setTab|setKind|setMode|setPeriod|setView|setSize|setUnit|setPay|set)$/;
const hasWord = (s) => /[A-Za-zʻʼ'‘’]{2,}/.test(s);
const looksCode = (s) => /^[\w$.\-\/:#@%[\]]+$/.test(s) && !/^[A-Z][a-z]+$/.test(s) || /^[a-z0-9_-]+( [a-z0-9_-]+)+$/.test(s) && /-/.test(s) || /[{};=<>]|=>|\(\)/.test(s) || /^(GET|POST|PUT|PATCH|DELETE)$/.test(s) || /^(image|application|text)\//.test(s) || /^\.|^#|^\d/.test(s.trim()) && !/ /.test(s);
function add(s, file, jsx = false) {
  const k = s.replace(/\s+/g, ' ').trim();
  const kc = k.replace(/\{\d+\}/g, "X");
  if (k.length < 2 || !hasWord(k.replace(/\{\d+\}/g, "")) || (!jsx && looksCode(kc))) return;   // JSX matni — har doim ekranda
  if (!out.has(k)) out.set(k, new Set());
  out.get(k).add(path.relative('src', file));
}
function tmpl(node) {
  let s = node.head.text, i = 0;
  for (const sp of node.templateSpans) s += `{${i++}}` + sp.literal.text;
  return s;
}
function calleeText(c, sf) { return c.expression.getText(sf); }
function visit(node, sf, file) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
  if (ts.isJsxText(node)) { add(node.text, file, true); return; }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
    const p = node.parent;
    let ok = true;
    if (p && ts.isJsxAttribute(p) && SKIP_ATTR.has(p.name.getText(sf))) ok = false;
    if (p && ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent) && SKIP_ATTR.has(p.parent.name.getText(sf))) ok = false;
    if (p && ts.isPropertyAssignment(p) && p.name === node) ok = false;
    if (p && ts.isPropertyAssignment(p) && /^(value|key|icon|tone|className|kind|type|path|id|unit|method|variant|status|to|sec|method)$/.test(p.name.getText(sf))) ok = false;
    if (p && ts.isBinaryExpression(p) && /^(===|!==|==|!=|in)$/.test(p.operatorToken.getText(sf))) ok = false;
    if (p && ts.isCaseClause(p)) ok = false;
    if (p && ts.isElementAccessExpression(p)) ok = false;
    if (p && ts.isCallExpression(p) && SKIP_CALL.test(calleeText(p, sf))) ok = false;
    if (p && ts.isTaggedTemplateExpression(p)) ok = false;
    let inJsx = false;
    for (let q = node.parent; q && !ts.isSourceFile(q); q = q.parent) {
      if (ts.isJsxAttribute(q)) { inJsx = !SKIP_ATTR.has(q.name.getText(sf)); break; }
      if (ts.isJsxExpression(q)) { inJsx = !!q.parent && (ts.isJsxElement(q.parent) || ts.isJsxFragment(q.parent)); break; }
      if (ts.isCallExpression(q) || ts.isBinaryExpression(q) && /^(===|!==)$/.test(q.operatorToken.getText(sf))) break;
    }
    if (ok) add(ts.isTemplateExpression(node) ? tmpl(node) : node.text, file, inJsx && ts.isStringLiteral(node) && /^[a-z']+$/i.test(node.text));
    if (ts.isTemplateExpression(node)) node.templateSpans.forEach((sp) => visit(sp.expression, sf, file));
    return;
  }
  ts.forEachChild(node, (c) => visit(c, sf, file));
}
function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (!/__tests__|auth|superadmin|i18n/.test(f)) walk(p); continue; }
    if (!/\.tsx?$/.test(f) || /\.d\.ts$/.test(f) || /^i18n/.test(f)) continue;
    const sf = ts.createSourceFile(p, fs.readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    visit(sf, sf, p);
  }
}
walk('src');
// Lug'at kalitlari
const dictSrc = fs.readFileSync('src/lib/i18n-ru.ts', 'utf8');
const dsf = ts.createSourceFile('d.ts', dictSrc, ts.ScriptTarget.Latest, true);
const keys = new Set();
(function v(n) { if (ts.isPropertyAssignment(n) && (ts.isStringLiteral(n.name) || ts.isIdentifier(n.name))) keys.add(n.name.text.replace(/\s+/g, ' ').trim()); ts.forEachChild(n, v); })(dsf);
// Tarjima shart bo'lmagan matnlar (texnik, brend, namunaviy qiymat)
const IGNORE = new Set((process.env.I18N_IGNORE || '').split('|').concat([
  '(max-width: 767px)', '(min-width: 1200px)', '(min-width: 768px)', 'input, textarea, [contenteditable]', 'input, textarea, select, [data-autofocus]',
  'var(--text2)', 'Bearer {0}', 'rawbt:base64,{0}', '{0}mm', 'Cola 1L', 'Non', 'Enter', '14 000 so\'m', "g'", "o'", 'Excel', 'Ulashish (iPhone)', "O'zbek tiliga o'tish", "O'zbekcha · Русский", '{0} ta', "{0} so'm", 'true', 'no', 'none', 'polite', 'list', 'listbox', 'dialog', 'vertical', 'RU', 'UZ', 'KB', 'AI', 'NovaPOS', 'PIN', 'PLU', 'qz.io/download',
]));
const missing = [...out.entries()].filter(([k]) => !keys.has(k) && !IGNORE.has(k)).sort();
for (const [k, files] of missing) console.log(`${k}    ← ${[...files].join(', ')}`);
console.log(`\n${out.size} ta matn, lug'atda yo'q: ${missing.length}`);
process.exitCode = missing.length ? 1 : 0;
