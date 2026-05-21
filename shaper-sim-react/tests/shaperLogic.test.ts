import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_DAMPING_RATIO,
    SHAPER_MIN_FREQS,
    SHAPERS,
    TEST_DAMPING_RATIOS,
    calculateToolheadModeFactors,
    computeStepperSpeedTorque,
    estimate_remaining_vibrations,
    generate_step_responses,
    generate_psd_curve,
    get_mzv_shaper,
    predict_resonance,
    scoreShapers,
    scoreShapersExact
} from '../src/lib/shaperLogic.ts';
import { getBeltDensity, getBeltTensionN } from '../src/lib/beltUtils.ts';

function assertClose(actual: number, expected: number, tolerance = 1e-12) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

function makeFreqs(maxHz: number, step = 0.5): Float64Array {
    const count = Math.floor(maxHz / step);
    const freqs = new Float64Array(count);
    for (let i = 0; i < count; i++) freqs[i] = (i + 1) * step;
    return freqs;
}

function lorentzian(freqs: Float64Array, center: number, width: number): Float64Array {
    const psd = new Float64Array(freqs.length);
    for (let i = 0; i < freqs.length; i++) {
        psd[i] = 1.0 / (1.0 + Math.pow((freqs[i] - center) / width, 2.0));
    }
    return psd;
}

describe('shaper formulas', () => {
    it('uses Klipper MZV decay over 0.75 pi, not ZV half-period decay', () => {
        const freq = 50.0;
        const damping = 0.1;
        const shaper = get_mzv_shaper(freq, damping);
        const df = Math.sqrt(1.0 - damping * damping);
        const mzvK = Math.exp(-0.75 * damping * Math.PI / df);
        const a1 = 1.0 - 1.0 / Math.sqrt(2.0);

        assertClose(shaper.A[0], a1);
        assertClose(shaper.A[1], (Math.sqrt(2.0) - 1.0) * mzvK);
        assertClose(shaper.A[2], a1 * mzvK * mzvK);
    });
});

describe('scoreShapers Klipper parity', () => {
    it('does not tune shapers below their Klipper minimum frequencies', () => {
        const freqs = makeFreqs(80);
        const psd = lorentzian(freqs, 52, 5);
        const { results } = scoreShapers(psd, freqs, 80, 5);

        for (const [name, minFreq] of Object.entries(SHAPER_MIN_FREQS)) {
            assert.ok(results[name].freq >= minFreq, `${name} tuned below ${minFreq} Hz`);
        }
    });

    it('keeps the highest tested frequency when vibration scores are tied', () => {
        const freqs = makeFreqs(80);
        const psd = new Float64Array(freqs.length);
        const { results } = scoreShapers(psd, freqs, 80, 5);

        for (const name of Object.keys(SHAPER_MIN_FREQS)) {
            assertClose(results[name].freq, 80.0, 1e-9);
        }
    });

    it('can recommend ZV for a narrow single-mode peak when smoothing tradeoff is favorable', () => {
        const freqs = makeFreqs(250);
        const psd = lorentzian(freqs, 60, 60 * 0.02);
        const { best_shaper } = scoreShapers(psd, freqs, 250, 5);

        assert.equal(best_shaper, 'zv');
    });

    it('keeps a separate exact Klipper-style exhaustive recommendation path', () => {
        const freqs = makeFreqs(250);
        const psd = lorentzian(freqs, 60, 60 * 0.02);
        const fast = scoreShapers(psd, freqs, 250, 5);
        const exact = scoreShapersExact(psd, freqs, 250, 5);

        assert.equal(fast.best_shaper, 'zv');
        assert.equal(exact.best_shaper, 'mzv');
    });

    it('reports the worst remaining vibration over Klipper test damping ratios', () => {
        const freqs = makeFreqs(120);
        const psd = lorentzian(freqs, 58, 9);
        const { results } = scoreShapers(psd, freqs, 120, 5);
        const tunedFreq = results.zv.freq;
        const shaper = SHAPERS.zv(tunedFreq, DEFAULT_DAMPING_RATIO);

        let worstFraction = 0.0;
        for (const damping of TEST_DAMPING_RATIOS) {
            const { fraction } = estimate_remaining_vibrations(shaper, damping, freqs, psd);
            if (fraction > worstFraction) worstFraction = fraction;
        }

        assertClose(results.zv.vibrations, worstFraction * 100.0, 1e-9);
    });
});

describe('toolhead offset model', () => {
    it('computes rigid-body yaw and tilt from r cross F vector math', () => {
        const com: [number, number, number] = [0, -20, -10];
        const adxl: [number, number, number] = [0, -45, 15];
        const nozzle: [number, number, number] = [0, -35, -40];

        const xFactors = calculateToolheadModeFactors('x', com, adxl, 'adxl', nozzle);
        assertClose(xFactors.yawTorqueMm, 20);
        assertClose(xFactors.yawMeasurementMm, 45);
        assertClose(xFactors.tiltTorqueMm, -10);
        assertClose(xFactors.tiltMeasurementMm, 15);

        const yFactors = calculateToolheadModeFactors('y', com, adxl, 'adxl', nozzle);
        assertClose(yFactors.yawTorqueMm, 0);
        assertClose(yFactors.yawMeasurementMm, 0);
        assertClose(yFactors.tiltTorqueMm, 10);
        assertClose(yFactors.tiltMeasurementMm, -15);
    });

    it('adds nozzle-local flex even when COM torque offsets are zero', () => {
        const freqs = makeFreqs(120);
        const center = 50;
        const base = generate_psd_curve(center, freqs, { axis: 'x', damping_ratio: 0.1 }, undefined, undefined, 'base');
        const adxl = generate_psd_curve(center, freqs, {
            axis: 'x',
            damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            adxl_offset: [0, -45, 15],
            nozzle_offset: [0, -35, -40]
        }, undefined, undefined, 'adxl');
        const nozzle = generate_psd_curve(center, freqs, {
            axis: 'x',
            damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            adxl_offset: [0, -45, 15],
            nozzle_offset: [0, -35, -40]
        }, undefined, undefined, 'nozzle');

        const flexIndex = Math.round((center * 1.35) / 0.5) - 1;
        assert.ok(adxl[flexIndex] > base[flexIndex], 'ADXL offset should see some local-flex participation');
        assert.ok(nozzle[flexIndex] > adxl[flexIndex] * 1.5, 'nozzle lever arm should see stronger local flex than carriage ADXL');
    });

    it('nozzleMountedADXL reports full local flex participation when sensor equals nozzle offset', () => {
        const com: [number, number, number] = [0, -20, -10];
        const offset: [number, number, number] = [0, -35, -40];
        const factors = calculateToolheadModeFactors('x', com, offset, 'adxl', offset);
        assert.equal(factors.localFlexParticipation, 1.0);
    });

    it('stiffer toolhead shifts local flex peak to higher frequency', () => {
        const freqs = makeFreqs(120);
        const center = 50;
        const nozzleOffset: [number, number, number] = [0, -35, -40];

        // Base PSD with no offsets (only the main resonance peak)
        const basePsd = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1
        }, undefined, undefined, 'base');

        const soft = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            nozzle_offset: nozzleOffset,
            toolhead_stiffness: 0.5
        }, undefined, undefined, 'nozzle');

        const stiff = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            nozzle_offset: nozzleOffset,
            toolhead_stiffness: 2.0
        }, undefined, undefined, 'nozzle');

        // Subtract the base peak to isolate the local flex contribution
        const softFlex = new Float64Array(freqs.length);
        const stiffFlex = new Float64Array(freqs.length);
        for (let i = 0; i < freqs.length; i++) {
            softFlex[i] = soft[i] - basePsd[i];
            stiffFlex[i] = stiff[i] - basePsd[i];
        }

        function findMaxIndex(psd: Float64Array, startIdx: number): number {
            let maxIdx = startIdx;
            for (let i = startIdx + 1; i < psd.length; i++) {
                if (psd[i] > psd[maxIdx]) maxIdx = i;
            }
            return maxIdx;
        }

        const baseEnd = Math.round(center / 0.5);
        const softIdx = findMaxIndex(softFlex, baseEnd);
        const stiffIdx = findMaxIndex(stiffFlex, baseEnd);
        assert.ok(stiffIdx > softIdx, `expected stiff peak index ${stiffIdx} > soft peak index ${softIdx}`);
    });

    it('bearing_preload does not shift local flex peak frequency', () => {
        const freqs = makeFreqs(120);
        const center = 50;
        const nozzle: [number, number, number] = [0, -35, -40];

        // Use com_offset=[0,0,0] so no yaw/tilt peaks. Local flex is the
        // only secondary peak, making the peak-finding deterministic.
        const basePsd = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1
        }, undefined, undefined, 'base');

        const lowPreload = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            nozzle_offset: nozzle,
            toolhead_stiffness: 1.0,
            bearing_preload: 0.5
        }, undefined, undefined, 'nozzle');

        const highPreload = generate_psd_curve(center, freqs, {
            axis: 'x', damping_ratio: 0.1,
            com_offset: [0, 0, 0],
            nozzle_offset: nozzle,
            toolhead_stiffness: 1.0,
            bearing_preload: 1.5
        }, undefined, undefined, 'nozzle');

        // Subtract base peak to isolate the local flex contribution
        const lowFlex = new Float64Array(freqs.length);
        const highFlex = new Float64Array(freqs.length);
        for (let i = 0; i < freqs.length; i++) {
            lowFlex[i] = lowPreload[i] - basePsd[i];
            highFlex[i] = highPreload[i] - basePsd[i];
        }

        // Local flex frequency uses toolhead_stiffness alone (not stiffness_multiplier),
        // so both curves should peak at the same index.
        const flexFreqMult = Math.max(1.25, 1.35 * Math.sqrt(1.0));
        const flexIdx = Math.round((center * flexFreqMult) / 0.5) - 1;

        function findMaxIndex(psd: Float64Array, startIdx: number): number {
            let maxIdx = startIdx;
            for (let i = startIdx + 1; i < psd.length; i++) {
                if (psd[i] > psd[maxIdx]) maxIdx = i;
            }
            return maxIdx;
        }

        const baseEnd = Math.round(center / 0.5);
        const lowIdx = findMaxIndex(lowFlex, baseEnd);
        const highIdx = findMaxIndex(highFlex, baseEnd);

        assert.equal(lowIdx, highIdx, 'local flex peak index should be same regardless of bearing_preload');
        assert.equal(lowIdx, flexIdx, `expected local flex peak at index ${flexIdx}`);
    });

    it('all-zero offsets produce only base peak identical to base target', () => {
        const freqs = makeFreqs(120);
        const center = 50;
        const base = generate_psd_curve(center, freqs, { axis: 'x', damping_ratio: 0.1 }, undefined, undefined, 'base');
        const adxl = generate_psd_curve(center, freqs, {
            axis: 'x',
            damping_ratio: 0.1,
            com_offset: [0, 0, 0]
        }, undefined, undefined, 'adxl');

        assert.equal(adxl.length, base.length);
        for (let i = 0; i < base.length; i++) {
            assertClose(adxl[i], base[i], 1e-9);
        }
    });
});

describe('physics helper behavior', () => {
    it('converts Gates belt tune frequency to static belt tension', () => {
        assertClose(getBeltTensionN(12000, 110), 9.1476, 1e-9);
    });

    it('drops predicted resonance when dynamic speed reduces motor stiffness', () => {
        const tension = getBeltTensionN(12000, 110);
        const density = getBeltDensity(12000);
        const staticResult = predict_resonance(450, 12000, tension, 1, 2200, 2, 550, 100, 50, 20, 84.5, density, 0);
        const speedResult = predict_resonance(450, 12000, tension, 1, 2200, 2, 550, 100, 50, 20, 84.5, density, 500);

        assert.ok(speedResult.f < staticResult.f, `expected ${speedResult.f} to be below ${staticResult.f}`);
    });

    it('makes speed torque drop-off depend on pulley motor revs', () => {
        const factorAtPulley = (pulleyTeeth: number) => computeStepperSpeedTorque({
            printSpeed: 600,
            pulleyTeeth,
            motorRotorTeeth: 50,
            motorVoltage: 24,
            motorRatedCurrent: 2.5,
            motorResistance: 1.2,
            motorInductance: 1.5,
            motorTorque: 550,
            motorCurrentPct: 100
        }).factor;

        const pulley16Factor = factorAtPulley(16);
        const pulley20Factor = factorAtPulley(20);
        const pulley24Factor = factorAtPulley(24);

        assert.ok(pulley16Factor < pulley20Factor, `expected 16T factor ${pulley16Factor} to be below 20T ${pulley20Factor}`);
        assert.ok(pulley20Factor < pulley24Factor, `expected 20T factor ${pulley20Factor} to be below 24T ${pulley24Factor}`);
    });

    it('reduces speed torque loss with higher supply voltage', () => {
        const base = {
            printSpeed: 600,
            pulleyTeeth: 20,
            motorRotorTeeth: 50,
            motorRatedCurrent: 2.5,
            motorResistance: 1.2,
            motorInductance: 1.5,
            motorTorque: 550,
            motorCurrentPct: 100
        };

        const factor24v = computeStepperSpeedTorque({ ...base, motorVoltage: 24 }).factor;
        const factor48v = computeStepperSpeedTorque({ ...base, motorVoltage: 48 }).factor;

        assert.ok(factor48v > factor24v, `expected 48V factor ${factor48v} to exceed 24V ${factor24v}`);
    });

    it('increases speed torque loss with higher phase inductance', () => {
        const base = {
            printSpeed: 500,
            pulleyTeeth: 20,
            motorRotorTeeth: 50,
            motorVoltage: 24,
            motorRatedCurrent: 2.5,
            motorResistance: 1.2,
            motorTorque: 550,
            motorCurrentPct: 100
        };

        const lowInductance = computeStepperSpeedTorque({ ...base, motorInductance: 0.8 }).factor;
        const highInductance = computeStepperSpeedTorque({ ...base, motorInductance: 4.0 }).factor;

        assert.ok(lowInductance > highInductance, `expected low inductance ${lowInductance} to exceed high inductance ${highInductance}`);
    });

    it('does not collapse frequency to zero when speed torque factor reaches zero', () => {
        const tension = getBeltTensionN(12000, 110);
        const density = getBeltDensity(12000);
        // At 800 mm/s with 24V/1.5mH, torque factor = 0. Frequency should
        // settle at a detent-torque floor, NOT collapse to zero or jump up.
        const staticResult = predict_resonance(450, 12000, tension, 1, 2200, 2, 550, 100, 50, 20, 84.5, density, 0);
        const speedResult = predict_resonance(450, 12000, tension, 1, 2200, 2, 550, 100, 50, 20, 84.5, density, 800);
        // Frequency must stay well above zero and below static (monotonic drop)
        assert.ok(speedResult.f > 25, `expected detent-floor freq > 25 Hz, got ${speedResult.f}`);
        assert.ok(speedResult.f < staticResult.f, `expected ${speedResult.f} to be below static ${staticResult.f}`);
    });

    it('keeps speed frequency monotonically decreasing past the torque cliff', () => {
        const args = [450, 12000, getBeltTensionN(12000, 110), 1, 2200, 2, 550, 100, 50, 20, 84.5, getBeltDensity(12000)] as const;
        const f630 = predict_resonance(...args, 630).f;
        const f650 = predict_resonance(...args, 650).f;
        const f800 = predict_resonance(...args, 800).f;
        assert.ok(f650 <= f630, `expected f650 ${f650} <= f630 ${f630}`);
        assert.ok(f800 <= f650 + 1e-9, `expected f800 ${f800} <= f650 ${f650}`);
    });

    it('keeps zero-speed electrical torque factor at full available current', () => {
        const result = computeStepperSpeedTorque({
            printSpeed: 0,
            pulleyTeeth: 20,
            motorRotorTeeth: 50,
            motorVoltage: 12,
            motorRatedCurrent: 2.5,
            motorResistance: 10,
            motorInductance: 20,
            motorTorque: 550,
            motorCurrentPct: 100
        });

        assert.equal(result.factor, 1);
        assert.equal(result.electricalHz, 0);
    });

    it('keeps zero-speed PSD generation equivalent to the static path', () => {
        const freqs = makeFreqs(120);
        const center = 60;
        const base = generate_psd_curve(center, freqs, { damping_ratio: 0.1 });
        const zeroSpeed = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, { print_speed: 0 });

        for (let i = 0; i < freqs.length; i++) {
            assertClose(zeroSpeed[i], base[i], 1e-12);
        }
    });

    it('adds a speed-simulation belt mesh peak at v / 2 Hz', () => {
        const freqs = makeFreqs(150);
        const center = 60;
        const base = generate_psd_curve(center, freqs, { damping_ratio: 0.1 });
        const speed = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, { print_speed: 200 });

        let bestDelta = 0;
        let bestFreq = 0;
        for (let i = 0; i < freqs.length; i++) {
            const delta = speed[i] - base[i];
            if (delta > bestDelta) {
                bestDelta = delta;
                bestFreq = freqs[i];
            }
        }

        assertClose(bestFreq, 100, 0.5);
        assert.ok(bestDelta > 0);
    });

    it('keeps shaped step response normalized near the commanded final position', () => {
        const shaper = get_mzv_shaper(50, DEFAULT_DAMPING_RATIO);
        const { shaped } = generate_step_responses(50, 0.1, shaper, 0.3, 0.0005);

        assertClose(shaped[shaped.length - 1], 1, 0.005);
    });
});

describe('golden shaper scoring', () => {
    it('exact scorer on clean single-peak PSD recommends ZV or MZV', () => {
        const freqs = makeFreqs(200);
        const psd = generate_psd_curve(50, freqs, { axis: 'x', damping_ratio: 0.1 });

        const { results, best_shaper } = scoreShapers(psd, freqs, 200, 5000);

        assert.ok(['zv', 'mzv'].includes(best_shaper), `expected ZV or MZV for clean peak, got ${best_shaper}`);

        const best = results[best_shaper];
        assert.ok(best.vibrations < 5, `expected < 5% vibrations, got ${best.vibrations}%`);
        assert.ok(Math.abs(best.freq - 50) < 5, `expected freq near 50 Hz, got ${best.freq}`);
    });

    it('exact scorer on dual-peak PSD picks a wider shaper', () => {
        const freqs = makeFreqs(200);
        const psd1 = generate_psd_curve(50, freqs, { axis: 'x', damping_ratio: 0.1 });
        const psd2 = generate_psd_curve(70, freqs, { axis: 'x', damping_ratio: 0.1 });
        const combined = new Float64Array(freqs.length);
        for (let i = 0; i < freqs.length; i++) {
            combined[i] = psd1[i] + psd2[i] * 0.8;
        }

        const { best_shaper } = scoreShapers(combined, freqs, 200, 5000);

        assert.ok(['ei', '2hump_ei', '3hump_ei'].includes(best_shaper),
            `expected wider shaper for dual peaks, got ${best_shaper}`);
    });
});

describe('belt mesh peak', () => {
    it('belt mesh peak appears at v/2 Hz in speed simulation', () => {
        const freqs = makeFreqs(200);
        const speed = 200; // mm/s
        const expectedMeshFreq = speed / 2; // 100 Hz

        // Generate baseline (no speed) and speed-enabled PSD to isolate mesh peak
        const basePsd = generate_psd_curve(50, freqs, {
            axis: 'x',
            damping_ratio: 0.1
        });
        const speedPsd = generate_psd_curve(50, freqs, {
            axis: 'x',
            damping_ratio: 0.1
        }, undefined, { print_speed: speed });

        const searchLow = expectedMeshFreq * 0.8;
        const searchHigh = expectedMeshFreq * 1.2;
        let peakDelta = 0;
        let peakFreq = 0;
        for (let i = 0; i < freqs.length; i++) {
            if (freqs[i] >= searchLow && freqs[i] <= searchHigh) {
                const delta = speedPsd[i] - basePsd[i];
                if (delta > peakDelta) {
                    peakDelta = delta;
                    peakFreq = freqs[i];
                }
            }
        }

        assert.ok(peakDelta > 0, 'expected a belt mesh peak near v/2 Hz');
        assert.ok(Math.abs(peakFreq - expectedMeshFreq) < 10,
            `expected belt mesh peak near ${expectedMeshFreq} Hz, found at ${peakFreq} Hz`);
    });
});

describe('shaper step response normalization', () => {
    it('shaper impulse coefficients sum to approximately 1 after normalization', () => {
        for (const [name, generator] of Object.entries(SHAPERS)) {
            const shaper = generator(50, 0.1);
            // Raw coefficients are normalized at estimation time (divided by sumA).
            // After this normalization, effective coefficients sum to 1.0, which is
            // verified by checking the step response converges to 1 for each shaper.
            const { shaped } = generate_step_responses(50, 0.1, shaper, 0.3, 0.0005);
            assertClose(shaped[shaped.length - 1], 1.0, 0.01,
                `${name}: step response should converge to 1 after normalization`);
        }
    });
});

describe('tension bifurcation', () => {
    it('splits the main resonance peak into two distinct peaks when belt_tension_delta > 0', () => {
        const freqs = makeFreqs(120);
        const center = 60;
        const base = generate_psd_curve(center, freqs, { damping_ratio: 0.1 });
        const split = generate_psd_curve(center, freqs, { damping_ratio: 0.1, belt_tension_delta: 30 });

        // Base should have its maximum value at center_freq (60 Hz)
        const baseMaxIdx = base.indexOf(Math.max(...base));
        assertClose(freqs[baseMaxIdx], 60, 0.5);

        // Split should have two distinct local maxima around the center frequency:
        // f_low ~ 60 * sqrt(1.0 - 0.55 * 0.3) = 54.8 Hz -> search 50-57 Hz
        // f_high ~ 60 * sqrt(1.0 + 0.55 * 0.3) = 64.7 Hz -> search 61-68 Hz
        let maxValLow = 0;
        let freqLow = 0;
        let maxValHigh = 0;
        let freqHigh = 0;

        for (let i = 0; i < freqs.length; i++) {
            const f = freqs[i];
            if (f >= 50 && f <= 58) {
                if (split[i] > maxValLow) {
                    maxValLow = split[i];
                    freqLow = f;
                }
            }
            if (f >= 61 && f <= 69) {
                if (split[i] > maxValHigh) {
                    maxValHigh = split[i];
                    freqHigh = f;
                }
            }
        }

        // Verify that the split PSD has peaks around 55 Hz and 65 Hz
        assert.ok(Math.abs(freqLow - 55) <= 1.0, `expected low peak near 55 Hz, got ${freqLow}`);
        assert.ok(Math.abs(freqHigh - 65) <= 1.0, `expected high peak near 65 Hz, got ${freqHigh}`);

        // Also verify the amplitude at center (60 Hz) is lower than the peaks (dip in the middle)
        const centerIdx = freqs.indexOf(60);
        assert.ok(split[centerIdx] < maxValLow, 'expected a dip at center frequency between the two peaks');
    });
});

describe('multi-harmonic stepper forcing', () => {
    it('generates RPS, electric, and VFA step frequency peaks in speed simulation', () => {
        const freqs = makeFreqs(500); // go up to 500 Hz
        const center = 60;
        const speed = 80; // mm/s
        const pulley_teeth = 20;
        const motor_rotor_teeth = 50;

        // Calculations:
        // rps = 80 / 40 = 2 Hz
        // elec_freq = 2 * 50 = 100 Hz
        // vfa_freq = 100 * 4 = 400 Hz
        // mesh_freq = 80 / 2 = 40 Hz

        const speedPsd = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, {
            print_speed: speed,
            pulley_teeth,
            motor_rotor_teeth
        });

        // Let's check that there is an added peak around each expected frequency.
        // We will compare against a zero-speed baseline to isolate speed-induced peaks.
        const basePsd = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, { print_speed: 0 });

        const checkPeakNear = (targetFreq: number, searchRange: number) => {
            let maxDelta = -1;
            let peakFreq = 0;
            const low = targetFreq - searchRange;
            const high = targetFreq + searchRange;
            for (let i = 0; i < freqs.length; i++) {
                if (freqs[i] >= low && freqs[i] <= high) {
                    const delta = speedPsd[i] - basePsd[i];
                    if (delta > maxDelta) {
                        maxDelta = delta;
                        peakFreq = freqs[i];
                    }
                }
            }
            assert.ok(maxDelta > 0, `no peak found near ${targetFreq} Hz`);
            assert.ok(Math.abs(peakFreq - targetFreq) <= 1.0, `expected peak at ${targetFreq} Hz, found at ${peakFreq} Hz`);
        };

        checkPeakNear(2, 1);    // RPS
        checkPeakNear(40, 3);   // Mesh
        checkPeakNear(100, 3);  // Elec
        checkPeakNear(400, 5);  // VFA/Step
    });

    it('ramps motor forcing amplitude with speed instead of jumping on at full strength', () => {
        const freqs = makeFreqs(500);
        const center = 60;
        const basePsd = generate_psd_curve(center, freqs, { damping_ratio: 0.1 });
        const crawlPsd = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, {
            print_speed: 0.1,
            pulley_teeth: 20,
            motor_rotor_teeth: 50
        });
        const fastPsd = generate_psd_curve(center, freqs, { damping_ratio: 0.1 }, undefined, {
            print_speed: 100,
            pulley_teeth: 20,
            motor_rotor_teeth: 50
        });

        const maxDelta = (psd: Float64Array) => {
            let max = 0;
            for (let i = 0; i < psd.length; i++) {
                max = Math.max(max, psd[i] - basePsd[i]);
            }
            return max;
        };

        assert.ok(maxDelta(crawlPsd) < maxDelta(fastPsd) * 0.01, 'crawl-speed forcing should stay near zero');
    });
});
