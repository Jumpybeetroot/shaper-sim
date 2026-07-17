import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getJunctionVelocityLimit, simulateCornerRinging } from '../src/lib/cornerSimulator.ts';
import { get_zv_shaper } from '../src/lib/shaperLogic.ts';

describe('simulateCornerRinging', () => {
    const defaultParams = {
        f_x: 40.0,
        f_y: 40.0,
        damping_ratio: 0.1,
        print_speed: 150.0,
        accel: 5000.0,
        scv: 5.0,
        shaper_x: null,
        shaper_y: null,
        t_cruise: 0.05,
        t_settle: 0.15,
        dt: 0.001
    };

    it('returns the correct structure with matched array lengths', () => {
        const result = simulateCornerRinging(defaultParams);

        assert.ok(result.times instanceof Float64Array);
        assert.ok(result.cmdX instanceof Float64Array);
        assert.ok(result.cmdY instanceof Float64Array);
        assert.ok(result.unshapedX instanceof Float64Array);
        assert.ok(result.unshapedY instanceof Float64Array);
        assert.ok(result.shapedX instanceof Float64Array);
        assert.ok(result.shapedY instanceof Float64Array);

        const len = result.times.length;
        assert.ok(len > 0);
        assert.equal(result.cmdX.length, len);
        assert.equal(result.cmdY.length, len);
        assert.equal(result.unshapedX.length, len);
        assert.equal(result.unshapedY.length, len);
        assert.equal(result.shapedX.length, len);
        assert.equal(result.shapedY.length, len);
    });

    it('starts a constant-velocity approach without artificial structural lag', () => {
        const shaper = get_zv_shaper(40.0, 0.1);
        const result = simulateCornerRinging({
            ...defaultParams,
            shaper_x: shaper,
            shaper_y: shaper,
            dt: 0.0005,
        });

        assert.ok(
            Math.abs(result.unshapedX[0] - result.cmdX[0]) < 1e-9,
            `unshaped X initial offset ${result.unshapedX[0] - result.cmdX[0]}`
        );
        assert.ok(
            Math.abs(result.shapedX[0] - result.cmdXShaped[0]) < 1e-9,
            `shaped X initial offset ${result.shapedX[0] - result.cmdXShaped[0]}`
        );
        assert.ok(Math.abs(result.unshapedY[0] - result.cmdY[0]) < 1e-9);
        assert.ok(Math.abs(result.shapedY[0] - result.cmdYShaped[0]) < 1e-9);
    });

    it('reduces residual vibrations when input shaping is active', () => {
        // Build a ZV shaper for X and Y axes
        const shaperX = get_zv_shaper(40.0, 0.1);
        const shaperY = get_zv_shaper(40.0, 0.1);

        const result = simulateCornerRinging({
            ...defaultParams,
            shaper_x: shaperX,
            shaper_y: shaperY
        });

        const len = result.times.length;

        // Calculate residual vibration at the very end of the simulation (settling phase)
        // Check the last 20 steps
        let maxUnshapedError = 0;
        let maxShapedError = 0;

        for (let i = len - 20; i < len; i++) {
            const errUnshapedX = Math.abs(result.unshapedX[i] - result.cmdX[i]);
            const errUnshapedY = Math.abs(result.unshapedY[i] - result.cmdY[i]);
            const errUnshaped = Math.sqrt(errUnshapedX * errUnshapedX + errUnshapedY * errUnshapedY);

            const errShapedX = Math.abs(result.shapedX[i] - result.cmdXShaped[i]);
            const errShapedY = Math.abs(result.shapedY[i] - result.cmdYShaped[i]);
            const errShaped = Math.sqrt(errShapedX * errShapedX + errShapedY * errShapedY);

            if (errUnshaped > maxUnshapedError) maxUnshapedError = errUnshaped;
            if (errShaped > maxShapedError) maxShapedError = errShaped;
        }

        // Shaped trajectory error should be dramatically smaller than unshaped trajectory error
        assert.ok(maxShapedError < maxUnshapedError, `Shaped error (${maxShapedError.toFixed(5)}) should be less than unshaped error (${maxUnshapedError.toFixed(5)})`);
        // In fact, with perfect MZV/ZV matching, it should settle close to zero
        assert.ok(maxShapedError < 0.15, `Shaped settling error should be extremely small (<0.15), got ${maxShapedError}`);
    });

    it('matches golden peak and settling bounds for default corner motion', () => {
        const shaperX = get_zv_shaper(40.0, 0.1);
        const shaperY = get_zv_shaper(40.0, 0.1);
        const result = simulateCornerRinging({
            ...defaultParams,
            shaper_x: shaperX,
            shaper_y: shaperY,
            dt: 0.0005,
        });

        const len = result.times.length;
        let peakUnshaped = 0;
        let peakShaped = 0;
        for (let i = 0; i < len; i++) {
            const du = Math.hypot(
                result.unshapedX[i] - result.cmdX[i],
                result.unshapedY[i] - result.cmdY[i]
            );
            const ds = Math.hypot(
                result.shapedX[i] - result.cmdXShaped[i],
                result.shapedY[i] - result.cmdYShaped[i]
            );
            if (du > peakUnshaped) peakUnshaped = du;
            if (ds > peakShaped) peakShaped = ds;
        }

        assert.ok(peakUnshaped > 0.05, `expected visible unshaped ringing, got ${peakUnshaped}`);
        assert.ok(peakUnshaped < 2.0, `unshaped peak overshoot out of range: ${peakUnshaped}`);
        assert.ok(peakShaped < peakUnshaped, 'shaped peak should stay below unshaped');
        assert.ok(peakShaped < 0.2, `shaped peak should stay small, got ${peakShaped}`);
    });
});

describe('getJunctionVelocityLimit', () => {
    const scv = 5;
    const accel = 24000;
    const diagonal = Math.SQRT1_2;

    it('preserves the Klipper SCV definition at a 90 degree corner', () => {
        assert.ok(Math.abs(getJunctionVelocityLimit([1, 0], [0, 1], scv, accel) - scv) < 1e-9);
    });

    it('allows a gentle turn to run faster than a 90 degree corner', () => {
        const gentle = getJunctionVelocityLimit([1, 0], [diagonal, diagonal], scv, accel);
        assert.ok(gentle > scv, `gentle junction limit ${gentle}`);
        assert.ok(gentle > 11.2 && gentle < 11.3, `gentle junction limit ${gentle}`);
    });

    it('slows a sharp turn below the 90 degree SCV limit', () => {
        const sharp = getJunctionVelocityLimit([1, 0], [-diagonal, diagonal], scv, accel);
        assert.ok(sharp < scv, `sharp junction limit ${sharp}`);
        assert.ok(sharp > 2.5 && sharp < 2.6, `sharp junction limit ${sharp}`);
    });

    it('handles straight moves and complete reversals explicitly', () => {
        assert.equal(getJunctionVelocityLimit([1, 0], [1, 0], scv, accel), Infinity);
        assert.equal(getJunctionVelocityLimit([1, 0], [-1, 0], scv, accel), 0);
    });
});
