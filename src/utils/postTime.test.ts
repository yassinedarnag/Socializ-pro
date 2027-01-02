import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usesOnlyKnownNumbers } from './businessIntelligence.ts';
import { languageRule } from './languages.ts';
import { canCheckWriting } from './marketingGrowthKit.ts';
import { isSchedule, joinSchedule, scheduleText, splitSchedule } from './postTime.ts';

test('a day and time keep the moment the customer meant, also in summer and winter', () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = 'Europe/Paris';
    assert.equal(joinSchedule('2027-01-10', '18:30'), '2027-01-10T18:30:00+01:00');
    assert.equal(joinSchedule('2027-07-10', '18:30'), '2027-07-10T18:30:00+02:00');
    process.env.TZ = 'America/St_Johns';
    assert.equal(joinSchedule('2027-01-10', '23:05'), '2027-01-10T23:05:00-03:30');
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
  assert.deepEqual([joinSchedule('', '18:30'), joinSchedule('2027-01-10', '')], ['', '2027-01-10']);
});

test('only real days and times are taken', () => {
  for (const ok of ['', '2027-01-10', '2027-01-10T18:30:00+01:00', '2027-01-10T09:00:00Z', '2027-01-10T09:00']) assert.ok(isSchedule(ok), ok);
  for (const bad of ['tomorrow', '2027-02-31', '2027-13-01', '2027-01-10T25:00:00Z', '2027-01-10T18:30:00+99:00', '2027-01-10 18:30']) assert.ok(!isSchedule(bad), bad);
  assert.deepEqual(splitSchedule('2027-01-10T18:30:00+01:00'), { day: '2027-01-10', time: '18:30' });
  assert.deepEqual([scheduleText('2027-01-10T18:30:00+01:00'), scheduleText('2027-01-10'), scheduleText('')], ['2027-01-10, 18:30', '2027-01-10', '']);
});

test('Darija in Latin letters is not used where numbers are checked, and Arabic digits are checked too', () => {
  assert.match(languageRule('darija_latin'), /Latin letters/);
  assert.match(languageRule('darija_latin', { checked: true }), /Arabic letters/);
  assert.match(languageRule('unknown'), /English/);
  assert.equal(usesOnlyKnownNumbers('تخفيض ٢٠٪', 'coffee'), false);
  assert.equal(usesOnlyKnownNumbers('تخفيض ٢٠٪', '20% off'), true);
});

test('the writing check is only for English', () => {
  assert.deepEqual(['Fresh bread for you', 'قهوة جديدة', 'Du pain frais chaque matin', 'Ahla b9ahwa jdida', 'Coffee for you قهوة'].map(canCheckWriting), [true, false, false, false, false]);
});
