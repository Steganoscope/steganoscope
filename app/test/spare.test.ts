import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundSpare } from '../src/lib/spare.ts';

const AAC = 4300; // bytes a second of sound at 32 kbit/s with its frame headers

test('a channel with room to spare for the sound gets the full spare', () => {
  assert.equal(soundSpare(15, 840, AAC), 80);
  assert.equal(soundSpare(8, 2830, AAC), 80);
  assert.equal(soundSpare(12, 1260, AAC), 80);
});

test('a channel that barely carries the sound gets little, as the extra would only slow it down', () => {
  assert.equal(soundSpare(4, 560, AAC), 25, 'less than the sound needs: the least');
  assert.equal(soundSpare(5, 250, AAC), 25);
  // At the middle settings the channel carries about half as much again as the sound.
  const middle = soundSpare(8, 840, AAC);
  assert.ok(middle >= 36 && middle <= 42, `the middle settings give ${middle}`);
});

test('it grows with the speed and with the size of a code, and stays between 25 and 80', () => {
  let last = 0;
  for (const speed of [4, 5, 6, 8, 10, 12, 15]) {
    const now = soundSpare(speed, 840, AAC);
    assert.ok(now >= last && now >= 25 && now <= 80);
    last = now;
  }
  last = 0;
  for (const block of [250, 375, 560, 840, 1260, 1890, 2830]) {
    const now = soundSpare(8, block, AAC);
    assert.ok(now >= last && now >= 25 && now <= 80);
    last = now;
  }
});

test('lighter sound leaves more room, so a lower bitrate gets more spare at the same settings', () => {
  assert.ok(soundSpare(8, 840, 2150) > soundSpare(8, 840, AAC));
  assert.equal(soundSpare(8, 840, 1075), 80);
});

test('what is not known gives the full spare', () => {
  assert.equal(soundSpare(8, 840, 0), 80);
  assert.equal(soundSpare(8, 840, NaN), 80);
});
