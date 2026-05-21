import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CORNER_MOTION_DEFAULTS,
  CORNER_VIEW_BOX,
  DISPLAY_WIGGLE_SCALE,
  buildCornerTracePaths,
  computeCornerPathWindow,
  cornerTimeAtMerge,
  resolveAxisShaper,
  runCornerSimulation,
} from '../src/lib/cornerMotion.ts';
import { simulateCornerRinging } from '../src/lib/cornerSimulator.ts';
import { get_zv_shaper } from '../src/lib/shaperLogic.ts';

const emptyScores = { results: {}, best_shaper: '' };

describe('cornerMotion', () => {
  it('exposes shared motion defaults', () => {
    assert.equal(CORNER_MOTION_DEFAULTS.speed, 150);
    assert.equal(CORNER_MOTION_DEFAULTS.accel, 5000);
  });

  it('uses fixed wiggle scale and view box (not speed-dependent)', () => {
    assert.equal(DISPLAY_WIGGLE_SCALE, 1);
    assert.ok(CORNER_VIEW_BOX.maxX > CORNER_VIEW_BOX.minX);
    assert.ok(CORNER_VIEW_BOX.maxY > CORNER_VIEW_BOX.minY);
  });

  it('path window is spatial so post-corner Y extent stays similar across speeds', () => {
    const base = {
      f_x: 40,
      f_y: 40,
      damping_ratio: 0.1,
      scv: 5,
      shaper_x: null,
      shaper_y: null,
      dt: 0.0005,
    };
    const slow = simulateCornerRinging({ ...base, print_speed: 90, accel: 20000 });
    const fast = simulateCornerRinging({ ...base, print_speed: 150, accel: 20000 });
    const wSlow = computeCornerPathWindow(slow, cornerTimeAtMerge(90, 20000, 5));
    const wFast = computeCornerPathWindow(fast, cornerTimeAtMerge(150, 20000, 5));
    const ySpanSlow = slow.cmdY[wSlow.end] - slow.cmdY[wSlow.cornerIdx];
    const ySpanFast = fast.cmdY[wFast.end] - fast.cmdY[wFast.cornerIdx];
    assert.ok(ySpanSlow > 4 && ySpanSlow < 7.5, `slow y span ${ySpanSlow}`);
    assert.ok(ySpanFast > 4 && ySpanFast < 7.5, `fast y span ${ySpanFast}`);
  });

  it('buildCornerTracePaths uses true nozzle positions at 1:1 scale', () => {
    const shaper = get_zv_shaper(40, 0.1);
    const sim = simulateCornerRinging({
      f_x: 40,
      f_y: 40,
      damping_ratio: 0.1,
      print_speed: 90,
      accel: 20000,
      scv: 5,
      shaper_x: shaper,
      shaper_y: shaper,
      dt: 0.0005,
    });
    const trace = buildCornerTracePaths(sim);

    assert.equal(trace.unshapedX[50], sim.unshapedX[50]);
    assert.equal(trace.unshapedY[80], sim.unshapedY[80]);
    assert.equal(trace.shapedX[50], sim.shapedX[50]);
    assert.equal(trace.shapedY[80], sim.shapedY[80]);
  });

  it('corner merge time grows with longer decel at low acceleration', () => {
    const fast = cornerTimeAtMerge(150, 20000, 5);
    const slow = cornerTimeAtMerge(150, 2000, 5);
    assert.ok(slow > fast);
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
