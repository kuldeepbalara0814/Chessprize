import test from 'node:test';
import assert from 'node:assert/strict';
import { updateRatings, DEFAULT_RATING, expectedScoreFor } from '../src/rating.js';

const newPlayer = () => ({ ...DEFAULT_RATING });

test('equal players: winner gains, loser loses about the same, both RDs shrink', () => {
  const a = newPlayer();
  const b = newPlayer();
  const [na, nb] = updateRatings(a, b, 1);
  assert.ok(na.rating > 1200, `winner rating ${na.rating}`);
  assert.ok(nb.rating < 1200, `loser rating ${nb.rating}`);
  assert.ok(Math.abs((na.rating - 1200) + (nb.rating - 1200)) < 1.5, 'roughly zero-sum at equal ratings');
  assert.ok(na.rd < 350 && nb.rd < 350, 'RD should shrink after a game');
  assert.ok(na.rd >= 30, 'RD should not go below the floor');
});

test('equal players: draw leaves ratings unchanged but shrinks RD', () => {
  const [na, nb] = updateRatings(newPlayer(), newPlayer(), 0.5);
  assert.ok(Math.abs(na.rating - 1200) < 0.01);
  assert.ok(Math.abs(nb.rating - 1200) < 0.01);
  assert.ok(na.rd < 350);
});

test('beating a stronger opponent gives more than beating a weaker one', () => {
  const me = newPlayer();
  const stronger = { rating: 1500, rd: 80, vol: 0.06 };
  const weaker = { rating: 900, rd: 80, vol: 0.06 };
  const [vsStrong] = updateRatings(me, stronger, 1);
  const [vsWeak] = updateRatings(me, weaker, 1);
  assert.ok(vsStrong.rating - 1200 > vsWeak.rating - 1200);
  assert.ok(expectedScoreFor(1200, 1500) < 0.5);
  assert.ok(expectedScoreFor(1200, 900) > 0.5);
});

test('a draw hurts the higher-rated player and helps the lower-rated one', () => {
  const high = { rating: 1400, rd: 80, vol: 0.06 };
  const low = { rating: 1200, rd: 80, vol: 0.06 };
  const [nh, nl] = updateRatings(high, low, 0.5);
  assert.ok(nh.rating < 1400, 'high rated should lose points on a draw');
  assert.ok(nl.rating > 1200, 'low rated should gain points on a draw');
});

test('extreme rating gap does not produce NaN', () => {
  const [na, nb] = updateRatings({ rating: 3000, rd: 40, vol: 0.06 }, { rating: 100, rd: 350, vol: 0.06 }, 1);
  assert.ok(Number.isFinite(na.rating) && Number.isFinite(nb.rating));
  assert.ok(na.rating >= nb.rating);
});
