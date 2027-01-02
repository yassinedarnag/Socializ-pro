import { parseSync, type Plugin } from 'vite';

/*
 * The screens are written in English. While the app is built, this finds every text a person can read and
 * puts a lookup around it, so that src/i18n/fr.ts and ar.ts can replace it. The files of the screens stay
 * as they are. src/i18n/i18n.test.ts fails when a text has no translation.
 */

/** Names whose value is always shown, also when it is a single word. */
const SHOWN = new Set(['label', 'title', 'text', 'hint', 'description', 'note', 'name', 'placeholder', 'detail', 'message', 'action', 'aria-label', 'alt', 'heading', 'sub', 'body', 'caption', 'help', 'unit', 'why', 'cta', 'center', 'empty', 'noun', 'one', 'many', 'short', 'long', 'question', 'answer']);
/** Names whose value is never shown. */
const HIDDEN = new Set(['className', 'class', 'type', 'key', 'id', 'name', 'htmlFor', 'href', 'src', 'd', 'style', 'role', 'value', 'defaultValue', 'autoComplete', 'method', 'headers', 'data-area', 'rel', 'target', 'fill', 'stroke', 'transform', 'viewBox', 'accept']);
/** Values from the server or from src/utils that are shown as they are. They come in English and are looked up when they are shown. */
const LOOKED_UP = new Set(['label', 'title', 'detail', 'text', 'note', 'hint', 'summary', 'status', 'stage', 'source', 'kind', 'role', 'angle', 'format', 'evidence', 'how', 'rule', 'basis', 'nextAction', 'blockedReason', 'audienceLabel', 'description', 'error', 'publishError', 'message', 'day', 'area', 'line']);
/** Words that are also data: names of networks, formats that are sent to the server, and the like. They stay English in the code. */
const KEEP = new Set(['MULTIVERSE ADVANCE', 'MULTIVERSE', 'ADVANCE', 'Multiverse', 'Instagram', 'LinkedIn', 'Facebook', 'TikTok', 'YouTube', 'X', 'WhatsApp', 'Google', 'Google Ads', 'usd', 'count', 'percent']);
/** Addresses, file names, fonts and files: not for reading. */
const NOT_WORDS = /workspaceId=|\/[?#]|^Bearer |\{0\}-|\.(csv|md)$|\/publish$|\d+px|^www\.|^clients\.|\/video|^\{0\}\/(approve|revise|undo|progress|(posts|pages)\/.*)$| font-normal$|@company|^yourhandle$|,Order date,|^\{(name|points|business)\}$|^\{0\}x ROAS$|^\$\{0\} CPA$|^Platform Owner$|^\{0\} Brand$/;

const isSentence = (s: string) => /^[A-Z][a-z]+[.…]$/.test(s) || /^[“A-Z0-9][^<>{}=;]*[a-z]/.test(s) && /\s/.test(s.trim()) && !/^[A-Z][a-z]+ [A-Z][a-z]+ Script/.test(s);
const hasWords = (s: string) => /[A-Za-z]{2}/.test(s);

/** What React makes of the text between two tags: line breaks and the spaces around them disappear. */
function jsxText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/);
  return lines
    .map((line, i) => {
      let out = line.replace(/\t/g, ' ');
      if (i > 0) out = out.replace(/^ +/, '');
      if (i < lines.length - 1) out = out.replace(/ +$/, '');
      return out;
    })
    .filter(Boolean)
    .join(' ')
    .replace(/&(amp|quot|apos|lt|gt|nbsp);/g, (_, name: string) => ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0' })[name]!);
}

export interface Translated {
  code: string;
  /** Every text that gets a lookup. */
  messages: string[];
  /** Single words and values that were left alone, to check by hand. */
  skipped: string[];
}

export function addLookups(code: string, file: string): Translated {
  const { program, errors } = parseSync(file, code, { lang: file.endsWith('x') ? 'tsx' : 'ts' });
  if (errors.length > 0) throw new Error(`${file}: ${errors[0]!.message}`);
  const edits: { at: number; end: number; text: string }[] = [];
  const messages = new Set<string>();
  const skipped = new Set<string>();
  const breaks = (from: number, to: number) => '\n'.repeat(code.slice(from, to).split('\n').length - 1);
  const keep = (message: string) => {
    const key = message.trim();
    messages.add(key);
    return JSON.stringify(message);
  };

  /** Text and {values} next to each other are one sentence: other languages put the words in another order. */
  const children = (nodes: any[]) => {
    let run: any[] = [];
    const close = () => {
      // Icons and blocks beside a sentence are not part of it. A name or number is.
      const beside = (p: any) => p.type === 'JSXText' ? !jsxText(p.value).trim() : /<[A-Za-z>]/.test(code.slice(p.start, p.end)) || !run.some((q) => q.type === 'JSXText' && hasWords(q.value));
      while (run.length > 0 && beside(run.at(-1))) run.pop();
      while (run.length > 0 && beside(run[0])) run.shift();
      const parts = run;
      run = [];
      let n = 0;
      const message = parts.map((p) => (p.type === 'JSXText' ? jsxText(p.value) : `{${n++}}`)).join('');
      if (!hasWords(message.replace(/\{\d+\}/g, '')) || KEEP.has(message.trim()) || NOT_WORDS.test(message)) return;
      parts.forEach((p, i) => {
        const open = i === 0 ? `{__tx(${keep(message)}, [` : '';
        const shut = i === parts.length - 1 ? '])}' : '';
        if (p.type === 'JSXText') edits.push({ at: p.start, end: p.end, text: open + breaks(p.start, p.end) + shut });
        else {
          edits.push({ at: p.start, end: p.expression.start, text: `${open}(${breaks(p.start, p.expression.start)}` });
          edits.push({ at: p.expression.end, end: p.end, text: `${breaks(p.expression.end, p.end)}),${shut}` });
        }
      });
    };
    for (const node of nodes) {
      const usable = node.type === 'JSXText' || (node.type === 'JSXExpressionContainer' && node.expression.type !== 'JSXEmptyExpression');
      if (usable) run.push(node);
      else close();
    }
    close();
  };

  const literal = (node: any, name: string | null, shown: boolean, attribute = false) => {
    const isTemplate = node.type === 'TemplateLiteral';
    const message: string = isTemplate ? node.quasis.map((q: any, i: number) => q.value.cooked + (i < node.expressions.length ? `{${i}}` : '')).join('') : node.value;
    const bare = message.replace(/\{\d+\}/g, '');
    if (!hasWords(bare) || KEEP.has(message) || NOT_WORDS.test(message)) return;
    const always = shown || (name !== null && SHOWN.has(name));
    if (!(always || isSentence(message.replace(/^\{\d+\} ?/, 'X ')))) {
      if (/^[A-Z][a-z]+$/.test(message)) skipped.add(message);
      return;
    }
    if (/^(\/|https?:|#|\.|[a-z]+[-_/:][a-z])/.test(message) || /(^|\s)(text|bg|border|rounded|flex|grid)-/.test(message)) return;
    const [l, r] = attribute ? ['{', '}'] : ['', ''];
    if (!isTemplate || node.expressions.length === 0) {
      edits.push({ at: node.start, end: node.end, text: `${l}__t(${keep(message)})${breaks(node.start, node.end)}${r}` });
      return;
    }
    edits.push({ at: node.start, end: node.expressions[0].start, text: `${l}__t(${keep(message)}, [(` });
    node.expressions.forEach((e: any, i: number) => {
      const next = node.expressions[i + 1];
      edits.push({ at: e.end, end: next ? next.start : node.end, text: next ? '), (' : `)])${r}` });
    });
  };

  const value = (node: any) => {
    edits.push({ at: node.start, end: node.start, text: '__v(' });
    edits.push({ at: node.end, end: node.end, text: ')' });
  };

  const walk = (node: any, name: string | null, shown: boolean): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, name, shown));
    switch (node.type) {
      case 'ImportDeclaration':
      case 'TSTypeAliasDeclaration':
      case 'TSInterfaceDeclaration':
      case 'TSTypeAnnotation':
      case 'TSTypeParameterInstantiation':
      case 'TaggedTemplateExpression':
      case 'JSXText':
        return;
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
        return walk(node.expression, name, shown);
      case 'JSXElement':
      case 'JSXFragment':
        children(node.children);
        if (node.openingElement) walk(node.openingElement.attributes, null, false);
        for (const child of node.children) walk(child.type === 'JSXExpressionContainer' ? child.expression : child, null, true);
        return;
      case 'JSXAttribute': {
        const attr = node.name.name as string;
        if (HIDDEN.has(attr) || !node.value) return;
        if (node.value.type === 'Literal') return literal(node.value, attr, false, true);
        return walk(node.value.expression ?? node.value, attr, SHOWN.has(attr));
      }
      case 'BinaryExpression':
        if (node.operator !== '+') return;
        walk(node.left, name, shown);
        return walk(node.right, name, shown);
      case 'SwitchStatement':
        walk(node.discriminant, null, false);
        return node.cases.forEach((c: any) => walk(c.consequent, null, false));
      case 'ConditionalExpression':
        walk(node.test, null, false);
        walk(node.consequent, name, shown);
        return walk(node.alternate, name, shown);
      case 'LogicalExpression':
        walk(node.left, name, node.operator === '&&' ? false : shown);
        return walk(node.right, name, shown);
      case 'CallExpression': {
        const callee = code.slice(node.callee.start, node.callee.end);
        if (/toLocale(Date|Time)?String$/.test(callee)) {
          const [where, how] = node.arguments;
          const words = how && /month|weekday|dateStyle/.test(code.slice(how.start, how.end));
          // Where the browser chose how to write a date, it still does in English.
          if (where && where.value === 'en-US' && words) edits.push({ at: where.start, end: where.end, text: '__locale()' });
          else if (where && where.value !== 'en-US') edits.push({ at: where.start, end: where.end, text: '__locale(true)' });
          else if (!where && /new Date/.test(callee)) edits.push({ at: node.end - 1, end: node.end, text: '__locale(true))' });
          return walk(node.callee, null, false);
        }
        // What a helper returns can be a label or "3 days".
        if (shown && node.callee.type === 'Identifier') value(node);
        walk(node.callee, null, false);
        // What goes to the server or is compared stays as it is.
        if (/(JSON\.stringify|includes|startsWith|endsWith|split|replace|replaceAll|test|toLocale\w+|getItem|setItem|querySelector|__ts)$/.test(callee)) return node.arguments.forEach((a: any) => a.type !== 'Literal' && !/stringify$/.test(callee) && walk(a, null, false));
        return walk(node.arguments, null, false);
      }
      case 'MemberExpression':
        // A label from a list (LABELS[x]) or a field that holds words.
        if (shown && (node.computed || LOOKED_UP.has(node.property.name))) value(node);
        walk(node.object, null, false);
        return node.computed ? walk(node.property, null, false) : undefined;
      case 'Identifier':
        if (shown) value(node);
        return;
      case 'Property': {
        const key = node.key.name ?? node.key.value ?? null;
        if (node.computed) walk(node.key, null, false);
        return HIDDEN.has(key) && !(key === 'name') ? undefined : walk(node.value, key, false);
      }
      case 'VariableDeclarator':
        return walk(node.init, null, false);
      case 'Literal':
        if (typeof node.value === 'string') literal(node, name, shown);
        return;
      case 'TemplateLiteral':
        literal(node, name, shown);
        return walk(node.expressions, null, shown || name === 'aria-label' || name === 'title');
      default:
        for (const key of Object.keys(node)) if (key !== 'type' && key !== 'start' && key !== 'end') walk(node[key], node.type === 'ArrayExpression' || node.type === 'ParenthesizedExpression' ? name : null, node.type === 'ParenthesizedExpression' && shown);
    }
  };
  walk(program.body, null, false);

  let out = code;
  // From the end to the start. At the same place a replacement goes before an insertion, which then stands in front of it.
  const order = edits.sort((a, b) => b.at - a.at || b.end - a.end);
  for (const e of order) out = out.slice(0, e.at) + e.text + out.slice(e.end);
  // At the end of the file, so that line numbers in error messages stay right.
  if (edits.length > 0) out += `\nimport { t as __t, tx as __tx, v as __v, dateLocale as __locale } from '/src/i18n/index.ts';\n`;
  return { code: out, messages: [...messages], skipped: [...skipped] };
}

/** The customer's side and the pages before it. The owner's dashboard is English. */
export const isTranslated = (id: string) => /\/src\/components\/(customer\/|(AuthGate|PasswordPages|Conversation|LegalLinks)\.tsx)/.test(id);

export const translatePlugin = (): Plugin => ({
  name: 'translate-screens',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0]!;
    if (!isTranslated(file)) return null;
    return { code: addLookups(code, file).code, map: null };
  },
});
