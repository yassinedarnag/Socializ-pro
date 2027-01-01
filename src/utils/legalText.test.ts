import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findBlanks, parseLegalText, renderLegalPage } from './legalText.ts';

test('legal text becomes headings, paragraphs and lists', () => {
  assert.deepEqual(parseLegalText('# 1. Who we are\r\nFirst line\nsecond line\n\nNew paragraph\n- one\n  goes on\n- two\n\n\n## Two\n#notaheading'), [
    { type: 'heading', text: '1. Who we are' },
    { type: 'text', text: 'First line\nsecond line' },
    { type: 'text', text: 'New paragraph' },
    { type: 'list', items: ['one goes on', 'two'] },
    { type: 'heading', text: 'Two' },
    { type: 'text', text: '#notaheading' },
  ]);
  assert.deepEqual(parseLegalText(' \n '), []);
});

test('blanks of a template are found', () => {
  assert.deepEqual(findBlanks('We are [Company name], {{address}}. [Company name] ____ see (a) [1]'), ['[Company name]', '{{address}}', '____']);
  assert.deepEqual(findBlanks('All filled in.'), []);
});

test('the page shows text only, and links only web addresses', () => {
  const html = renderLegalPage({ kind: 'privacy', other: null, date: new Date('2027-01-05T10:00:00Z'), nonce: 'n', text: '# <img src=x>\n<script>alert(1)</script> see https://a.example/x?a=1&b="onclick=. or javascript:alert(1)' });
  assert.ok(!html.includes('<script') && !html.includes('<img') && !html.includes('href="javascript'));
  assert.ok(html.includes('<a href="https://a.example/x?a=1&#38;b=" rel="nofollow noopener">'), html);
  assert.match(html, /5 January 2027/);
});
