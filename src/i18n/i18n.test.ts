import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { addLookups, isTranslated } from '../../scripts/translate.ts';
import ar from './ar.ts';
import fr from './fr.ts';
import { dateLocale, pickLanguage, t, use, v } from './index.ts';

const src = path.join(import.meta.dirname, '..');
const screens = (fs.readdirSync(src, { recursive: true }) as string[]).map((f) => path.join(src, f)).filter((f) => /\.tsx?$/.test(f) && isTranslated(f));
const places = (text: string) => new Set(text.match(/\{\d+\}/g) ?? []);

describe('languages of the customer side', () => {
  afterEach(() => use('en', {}));

  it('has a French and an Arabic text for everything on the screens', () => {
    const missing = screens.flatMap((file) => addLookups(fs.readFileSync(file, 'utf8'), file).messages.filter((m) => !Object.hasOwn(fr, m) || !Object.hasOwn(ar, m)).map((m) => `${path.basename(file)}: ${m}`));
    assert.ok(screens.length > 50);
    assert.deepEqual(missing, []);
  });

  it('has the same texts in both languages, and no value that the English text does not have', () => {
    assert.deepEqual(Object.keys(fr).sort(), Object.keys(ar).sort());
    for (const table of [fr, ar]) {
      for (const [key, text] of Object.entries(table)) {
        assert.ok(text.trim(), key);
        for (const p of places(text)) assert.ok(places(key).has(p), `${key} → ${text}`);
      }
    }
  });

  it('leaves values alone that go to the server', () => {
    const { code } = addLookups(`const a = <select value={x}><option value="Warm and friendly">Warm and friendly</option></select>;\nawait send(JSON.stringify({ title: 'Call the customer' }));\nif (x === 'Not answered') go();`, 'a.tsx');
    assert.match(code, /value="Warm and friendly"/);
    assert.match(code, /title: 'Call the customer'/);
    assert.match(code, /x === 'Not answered'/);
    // A choice without its own value would send the translated word.
    for (const file of screens) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /<option(?![^>]*value=)[^>]*>/, file);
  });

  it('puts names and numbers in the order of the language', () => {
    use('fr', { 'Move {0} to {1}': 'Vers {1} : {0}', day: 'jour', days: 'jours', 'Wait {0}': 'Attendez {0}' });
    assert.equal(t('Move {0} to {1}', ['Anna', 'Won']), 'Vers Won : Anna');
    assert.equal(t('Wait {0}', ['3 days']), 'Attendez 3 jours');
    assert.equal(t(' Wait {0} ', ['$1']), ' Attendez $1 ');
    assert.equal(t('Not in the list {0}', [1]), 'Not in the list 1');
  });

  it('finds sentences of the server, and leaves names and posts as they are', () => {
    use('ar', ar);
    assert.equal(v('New'), 'جديد');
    assert.equal(v('This file is not a complete JPG or PNG picture.'), ar['This file is not a complete JPG or PNG picture.']);
    for (const own of ['Anna Example', 'Rye bread', 'Fresh bread every morning at our shop.', '', 'anna@example.com']) assert.equal(v(own), own);
    assert.equal(v(5), 5);
    assert.match(v('January 2027'), /2027/);
    assert.notEqual(v('January 2027'), 'January 2027');
    const start = Date.now();
    v(`${'This is {0} of a and b '.repeat(17)}`.slice(0, 400));
    assert.ok(Date.now() - start < 500);
  });

  it('takes the choice of the person first, then the browser, then English', () => {
    assert.equal(pickLanguage('fr', ['ar-MA']), 'fr');
    assert.equal(pickLanguage(null, ['de-DE', 'ar-MA', 'en']), 'ar');
    assert.equal(pickLanguage('xx', ['de']), 'en');
    assert.equal(dateLocale(), 'en-US');
    assert.equal(dateLocale(true), undefined);
  });
});
