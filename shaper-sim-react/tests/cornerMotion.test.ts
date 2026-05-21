import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CORNER_MOTION_DEFAULTS,
  resolveAxisShaper,
  runCornerSimulation,
} from '../src/lib/cornerMotion.ts';
import { get_zv_shaper } from '../src/lib/shaperLogic.ts';

const emptyScores = { results: {}, best_shaper: '' };

describe('cornerMotion', () => {
  it('exposes shared motion defaults', () => {
    assert.equal(CORNER_MOTION_DEFAULTS.speed, 150);
    assert.equal(CORNER_MOTION_DEFAULTS.accel, 5000);
  });

  it('builds shapers at Klipper deployment damping', () => {
    const shaper = resolveAxisShaper('zv', '', 42);
    const reference = get_zv_shaper(42, 0.1);
    assert.deepEqual(shaper?.A, reference.A);
    assert.deepEqual(shaper?.T, reference.T);
  });

  it('reports loading when worker results are not ready', () => {
    const out = runCornerSimulation({
      predX: 40,
      predY: 38,
      dampingRatio: 0.1,
      scv: 5,
      printSpeed: 150,
      accel: 5000,
      selectedShaper: 'recommended',
      activeScoreX: emptyScores,
      activeScoreY: emptyScores,
      workerReady: false,
      simulationError: null,
    });
    assert.equal(out.status, 'loading');
    assert.equal(out.simResult, null);
  });

  it('reports error when worker simulation failed', () => {
    const out = runCornerSimulation({
      predX: 40,
      predY: 38,
      dampingRatio: 0.1,
      scv: 5,
      printSpeed: 150,
      accel: 5000,
      selectedShaper: 'zv',
      activeScoreX: { results: {}, best_shaper: 'zv' },
      activeScoreY: { results: {}, best_shaper: 'zv' },
      workerReady: true,
      simulationError: 'Worker blew up',
    });
    assert.equal(out.status, 'error');
    assert.match(out.statusMessage, /Worker blew up/);
  });
});
