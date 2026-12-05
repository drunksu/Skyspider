import test from 'node:test';
import assert from 'node:assert/strict';
import { runAll, passes } from '../tools/swing_bot.mjs';

test('机器人路线达到指标', () => {
  for (const m of runAll()) {
    assert.ok(passes(m), JSON.stringify(m));
  }
});