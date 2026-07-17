import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CORNER_MOTION_DEFAULTS,
  CORNER_VIEW_BOX,
  DISPLAY_WIGGLE_SCALE,
  buildCornerTracePaths,
  computeCornerQualityMetrics,
  computeCornerPathWindow,
  cornerTimeAtMerge,
  resolveAxisShaper,
  runCornerSimulation,
} from '../src/lib/cornerMotion.ts';
import { simulateCornerRinging } from '../src/lib/cornerSimulator.ts';
import { get_3hump_ei_shaper, get_mzv_shaper, get_zv_shaper } from '../src/lib/shaperLogic.ts';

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
    const shaper = resolveAxisShaper('zv', emptyScores, 42);
    const reference = get_zv_shaper(42, 0.1);
    assert.deepEqual(shaper?.A, reference.A);
    assert.deepEqual(shaper?.T, reference.T);
  });

  it('uses the fitted shaper score frequency for the visualized corner shaper', () => {
    const scoreSet = {
      best_shaper: 'zv',
      results: {
        zv: {
          freq: 54,
          smoothing: 0.08,
          vibrations: 0.2,
          max_accel: 7000,
        },
      },
    };

    const shaper = resolveAxisShaper('zv', scoreSet, 42);
    const reference = get_zv_shaper(54, 0.1);
    assert.deepEqual(shaper?.A, reference.A);
    assert.deepEqual(shaper?.T, reference.T);
  });

  it('uses the fitted frequency when resolving the recommended shaper', () => {
    const scoreSet = {
      best_shaper: 'zv',
      results: {
        zv: {
          freq: 54,
          smoothing: 0.08,
          vibrations: 0.2,
          max_accel: 7000,
        },
      },
    };

    const shaper = resolveAxisShaper('recommended', scoreSet, 42);
    const reference = get_zv_shaper(54, 0.1);
    assert.deepEqual(shaper?.A, reference.A);
    assert.deepEqual(shaper?.T, reference.T);
  });

  it('reports geometric corner quality instead of shaper time delay and travel-axis lag', () => {
    const shaperX = get_mzv_shaper(48.5, 0.1);
    const shaperY = get_mzv_shaper(38.2, 0.1);
    const sim = simulateCornerRinging({
      f_x: 48.5,
      f_y: 38.2,
      damping_ratio: 0.1,
      print_speed: 390,
      accel: 26500,
      scv: 5,
      shaper_x: shaperX,
      shaper_y: shaperY,
      dt: 0.0005,
    });
    const cornerMergeTime = cornerTimeAtMerge(390, 26500, 5);
    const metrics = computeCornerQualityMetrics(sim, cornerMergeTime, shaperX, shaperY);

    let sameTimePlannerPeak = 0;
    let sameTimeVectorTrackingPeak = 0;
    for (let i = 0; i < sim.times.length; i++) {
      if (sim.times[i] < cornerMergeTime) continue;
      sameTimePlannerPeak = Math.max(
        sameTimePlannerPeak,
        Math.hypot(sim.shapedX[i] - sim.cmdX[i], sim.shapedY[i] - sim.cmdY[i])
      );
      sameTimeVectorTrackingPeak = Math.max(
        sameTimeVectorTrackingPeak,
        Math.hypot(sim.shapedX[i] - sim.cmdXShaped[i], sim.shapedY[i] - sim.cmdYShaped[i])
      );
    }

    assert.ok(sameTimePlannerPeak > 1, `same-time planner error ${sameTimePlannerPeak}`);
    assert.ok(sameTimeVectorTrackingPeak > 0.3, `same-time vector tracking ${sameTimeVectorTrackingPeak}`);
    assert.ok(metrics.cornerPathError < 0.15, `geometric corner path error ${metrics.cornerPathError}`);
    assert.ok(metrics.residualRinging < 0.02, `normal wall ringing ${metrics.residualRinging}`);
    assert.ok(metrics.shaperPathSmoothing > 0.1, `shaper path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.sameTimeFollowingError > 0.3, `same-time following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.crossTrackError < metrics.sameTimeFollowingError);
    assert.ok(metrics.alongTrackLag <= metrics.sameTimeFollowingError + 1e-9);
  });

  it('separates zigzag path smoothing from residual ringing', () => {
    const shaperX = get_mzv_shaper(148.1, 0.1);
    const shaperY = get_mzv_shaper(98.8, 0.1);
    const sim = simulateCornerRinging({
      f_x: 148.1,
      f_y: 98.8,
      damping_ratio: 0.1,
      print_speed: 350,
      accel: 24000,
      scv: 5,
      shaper_x: shaperX,
      shaper_y: shaperY,
      dt: 0.0005,
      scenario: 'zigzag',
    });

    const metrics = computeCornerQualityMetrics(
      sim,
      cornerTimeAtMerge(350, 24000, 5),
      shaperX,
      shaperY,
      'zigzag'
    );

    assert.ok(metrics.residualRinging < 0.001, `residual ringing ${metrics.residualRinging}`);
    assert.ok(metrics.shaperPathSmoothing > 0.14, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.shaperPathSmoothing < 0.17, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.sameTimeFollowingError > 0.04, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.sameTimeFollowingError < 0.08, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.crossTrackError <= metrics.sameTimeFollowingError);
    assert.ok(metrics.cornerPathError > metrics.shaperPathSmoothing, `corner path error ${metrics.cornerPathError}`);
    assert.ok(
      metrics.cornerPathError - metrics.shaperPathSmoothing < 0.03,
      `path error delta ${metrics.cornerPathError - metrics.shaperPathSmoothing}`
    );
  });

  it('keeps moderate zigzag below the worst-case tiny-feature stress path', () => {
    const shaperX = get_mzv_shaper(148.1, 0.1);
    const shaperY = get_mzv_shaper(98.8, 0.1);
    const base = {
      f_x: 148.1,
      f_y: 98.8,
      damping_ratio: 0.1,
      print_speed: 350,
      accel: 24000,
      scv: 5,
      shaper_x: shaperX,
      shaper_y: shaperY,
      dt: 0.0005,
    };
    const moderate = simulateCornerRinging({ ...base, scenario: 'moderate_zigzag' });
    const worstCase = simulateCornerRinging({ ...base, scenario: 'zigzag' });
    const cornerMergeTime = cornerTimeAtMerge(350, 24000, 5);
    const moderateMetrics = computeCornerQualityMetrics(
      moderate,
      cornerMergeTime,
      shaperX,
      shaperY,
      'moderate_zigzag'
    );
    const worstCaseMetrics = computeCornerQualityMetrics(
      worstCase,
      cornerMergeTime,
      shaperX,
      shaperY,
      'zigzag'
    );

    assert.ok(moderateMetrics.residualRinging < 0.001, `residual ${moderateMetrics.residualRinging}`);
    assert.ok(moderateMetrics.shaperPathSmoothing > 0.08, `moderate smoothing ${moderateMetrics.shaperPathSmoothing}`);
    assert.ok(moderateMetrics.shaperPathSmoothing < 0.13, `moderate smoothing ${moderateMetrics.shaperPathSmoothing}`);
    assert.ok(
      moderateMetrics.shaperPathSmoothing < worstCaseMetrics.shaperPathSmoothing,
      `moderate ${moderateMetrics.shaperPathSmoothing} vs worst ${worstCaseMetrics.shaperPathSmoothing}`
    );
    assert.ok(
      moderateMetrics.cornerPathError < worstCaseMetrics.cornerPathError,
      `moderate ${moderateMetrics.cornerPathError} vs worst ${worstCaseMetrics.cornerPathError}`
    );
  });

  it('does not measure the whole move when residual start is beyond the simulation duration', () => {
    const shaperX = get_3hump_ei_shaper(5, 0.1);
    const shaperY = get_3hump_ei_shaper(5, 0.1);
    const sim = simulateCornerRinging({
      f_x: 5,
      f_y: 5,
      damping_ratio: 0.1,
      print_speed: 150,
      accel: 5000,
      scv: 5,
      shaper_x: shaperX,
      shaper_y: shaperY,
      dt: 0.0005,
    });

    const metrics = computeCornerQualityMetrics(
      sim,
      cornerTimeAtMerge(150, 5000, 5),
      shaperX,
      shaperY
    );

    assert.equal(metrics.residualRinging, 0);
    assert.equal(metrics.shapedSettleDist, 0);
    assert.ok(metrics.cornerPathError > 0.2, `corner path error ${metrics.cornerPathError}`);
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

  it('runs y_to_x scenario simulation and calculates correct metrics', () => {
    const shaperX = get_zv_shaper(40, 0.1);
    const shaperY = get_zv_shaper(40, 0.1);
    const out = runCornerSimulation({
      predX: 40,
      predY: 40,
      dampingRatio: 0.1,
      scv: 5,
      printSpeed: 150,
      accel: 5000,
      selectedShaper: 'zv',
      activeScoreX: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      activeScoreY: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      workerReady: true,
      simulationError: null,
      scenario: 'y_to_x',
    });
    assert.equal(out.status, 'ready');
    assert.ok(out.simResult);

    const cornerMergeTime = cornerTimeAtMerge(150, 5000, 5);
    const metrics = computeCornerQualityMetrics(out.simResult!, cornerMergeTime, shaperX, shaperY, 'y_to_x');
    assert.ok(metrics.residualRinging < 0.001, `residual ringing ${metrics.residualRinging}`);
    assert.ok(metrics.cornerPathError < 0.03, `corner path error ${metrics.cornerPathError}`);
    assert.ok(metrics.shaperPathSmoothing > 0.04, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.shaperPathSmoothing < 0.08, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.sameTimeFollowingError > 0.05, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.sameTimeFollowingError < 0.12, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.crossTrackError <= metrics.sameTimeFollowingError);
    assert.equal(metrics.shapedSettleDist, 0);
  });

  it('runs zigzag scenario simulation and calculates correct metrics', () => {
    const shaperX = get_zv_shaper(40, 0.1);
    const shaperY = get_zv_shaper(40, 0.1);
    const out = runCornerSimulation({
      predX: 40,
      predY: 40,
      dampingRatio: 0.1,
      scv: 5,
      printSpeed: 150,
      accel: 5000,
      selectedShaper: 'zv',
      activeScoreX: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      activeScoreY: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      workerReady: true,
      simulationError: null,
      scenario: 'zigzag',
    });
    assert.equal(out.status, 'ready');
    assert.ok(out.simResult);

    const cornerMergeTime = cornerTimeAtMerge(150, 5000, 5);
    const metrics = computeCornerQualityMetrics(out.simResult!, cornerMergeTime, shaperX, shaperY, 'zigzag');
    assert.ok(metrics.residualRinging < 0.001, `residual ringing ${metrics.residualRinging}`);
    assert.ok(metrics.cornerPathError < 0.03, `corner path error ${metrics.cornerPathError}`);
    assert.ok(metrics.shaperPathSmoothing > 0.04, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.shaperPathSmoothing < 0.08, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.sameTimeFollowingError > 0.05, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.sameTimeFollowingError < 0.12, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.crossTrackError <= metrics.sameTimeFollowingError);
    assert.equal(metrics.shapedSettleDist, 0);
  });

  it('runs moderate zigzag scenario simulation and calculates correct metrics', () => {
    const shaperX = get_zv_shaper(40, 0.1);
    const shaperY = get_zv_shaper(40, 0.1);
    const out = runCornerSimulation({
      predX: 40,
      predY: 40,
      dampingRatio: 0.1,
      scv: 5,
      printSpeed: 150,
      accel: 5000,
      selectedShaper: 'zv',
      activeScoreX: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      activeScoreY: { results: { zv: { freq: 40, smoothing: 0.05, vibrations: 0.1, max_accel: 5000 } }, best_shaper: 'zv' },
      workerReady: true,
      simulationError: null,
      scenario: 'moderate_zigzag',
    });
    assert.equal(out.status, 'ready');
    assert.ok(out.simResult);

    const cornerMergeTime = cornerTimeAtMerge(150, 5000, 5);
    const metrics = computeCornerQualityMetrics(out.simResult!, cornerMergeTime, shaperX, shaperY, 'moderate_zigzag');
    assert.ok(metrics.residualRinging < 0.001, `residual ringing ${metrics.residualRinging}`);
    assert.ok(metrics.cornerPathError < 0.02, `corner path error ${metrics.cornerPathError}`);
    assert.ok(metrics.shaperPathSmoothing > 0.02, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.shaperPathSmoothing < 0.08, `path smoothing ${metrics.shaperPathSmoothing}`);
    assert.ok(metrics.sameTimeFollowingError > 0.05, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.sameTimeFollowingError < 0.12, `following ${metrics.sameTimeFollowingError}`);
    assert.ok(metrics.crossTrackError <= metrics.sameTimeFollowingError);
    assert.equal(metrics.shapedSettleDist, 0);
  });

  it('keeps equal-axis corner metrics symmetric when travel axes are swapped', () => {
    const shaper = get_zv_shaper(40, 0.1);
    const base = {
      f_x: 40,
      f_y: 40,
      damping_ratio: 0.1,
      print_speed: 150,
      accel: 5000,
      scv: 5,
      shaper_x: shaper,
      shaper_y: shaper,
      dt: 0.0005,
    };
    const mergeTime = cornerTimeAtMerge(150, 5000, 5);
    const xy = computeCornerQualityMetrics(
      simulateCornerRinging({ ...base, scenario: 'x_to_y' }),
      mergeTime,
      shaper,
      shaper,
      'x_to_y'
    );
    const yx = computeCornerQualityMetrics(
      simulateCornerRinging({ ...base, scenario: 'y_to_x' }),
      mergeTime,
      shaper,
      shaper,
      'y_to_x'
    );

    assert.ok(Math.abs(xy.cornerPathError - yx.cornerPathError) < 1e-9);
    assert.ok(Math.abs(xy.crossTrackError - yx.crossTrackError) < 1e-9);
    assert.ok(Math.abs(xy.alongTrackLag - yx.alongTrackLag) < 1e-9);
  });

  it('scales dynamic path response with acceleration and resonance frequency', () => {
    const run = (frequency: number, accel: number) => {
      const shaper = get_zv_shaper(frequency, 0.1);
      const sim = simulateCornerRinging({
        f_x: frequency,
        f_y: frequency,
        damping_ratio: 0.1,
        print_speed: 150,
        accel,
        scv: 5,
        shaper_x: shaper,
        shaper_y: shaper,
        dt: 0.0005,
      });
      return computeCornerQualityMetrics(sim, cornerTimeAtMerge(150, accel, 5), shaper, shaper);
    };

    const lowAccel = run(40, 2500);
    const highAccel = run(40, 10000);
    const lowFrequency = run(40, 5000);
    const highFrequency = run(80, 5000);

    assert.ok(highAccel.cornerPathError > lowAccel.cornerPathError);
    assert.ok(highAccel.crossTrackError > lowAccel.crossTrackError);
    assert.ok(highFrequency.cornerPathError < lowFrequency.cornerPathError);
    assert.ok(highFrequency.crossTrackError < lowFrequency.crossTrackError);
  });

  it('keeps path response stable when the integration timestep is halved', () => {
    const shaper = get_zv_shaper(40, 0.1);
    const run = (dt: number) => {
      const sim = simulateCornerRinging({
        f_x: 40,
        f_y: 40,
        damping_ratio: 0.1,
        print_speed: 150,
        accel: 5000,
        scv: 5,
        shaper_x: shaper,
        shaper_y: shaper,
        dt,
      });
      return computeCornerQualityMetrics(sim, cornerTimeAtMerge(150, 5000, 5), shaper, shaper);
    };

    const coarse = run(0.0005);
    const fine = run(0.00025);
    assert.ok(Math.abs(coarse.cornerPathError - fine.cornerPathError) < 0.002);
    assert.ok(Math.abs(coarse.crossTrackError - fine.crossTrackError) < 0.001);
    assert.ok(Math.abs(coarse.alongTrackLag - fine.alongTrackLag) < 0.001);
  });

  it('keeps corner metrics finite across low, default, and high motion settings', () => {
    const shaperX = get_zv_shaper(40, 0.1);
    const shaperY = get_zv_shaper(40, 0.1);
    const motionSettings = [
      { print_speed: 20, accel: 1000 },
      { print_speed: 150, accel: 5000 },
      { print_speed: 1000, accel: 100000 },
    ];
    const scenarios = ['x_to_y', 'moderate_zigzag', 'zigzag'] as const;

    for (const motion of motionSettings) {
      for (const scenario of scenarios) {
        const sim = simulateCornerRinging({
          f_x: 40,
          f_y: 40,
          damping_ratio: 0.1,
          scv: 5,
          shaper_x: shaperX,
          shaper_y: shaperY,
          dt: 0.0005,
          scenario,
          ...motion,
        });
        const metrics = computeCornerQualityMetrics(
          sim,
          cornerTimeAtMerge(motion.print_speed, motion.accel, 5),
          shaperX,
          shaperY,
          scenario
        );

        for (const [name, value] of Object.entries(metrics)) {
          assert.ok(Number.isFinite(value), `${scenario} ${name} must be finite at ${motion.print_speed} mm/s`);
          assert.ok(value >= 0, `${scenario} ${name} must be non-negative at ${motion.print_speed} mm/s`);
        }
        assert.ok(metrics.residualRinging < 0.001, `${scenario} residual ringing ${metrics.residualRinging}`);
      }
    }
  });
});
