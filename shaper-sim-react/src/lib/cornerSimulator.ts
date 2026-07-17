import type { Shaper } from './shaperLogic';

export type CornerScenario = 'x_to_y' | 'y_to_x' | 'moderate_zigzag' | 'zigzag';

export interface CornerSimParams {
    f_x: number;
    f_y: number;
    damping_ratio: number;
    print_speed: number; // mm/s
    accel: number;       // mm/s^2
    scv: number;         // mm/s
    shaper_x: Shaper | null;
    shaper_y: Shaper | null;
    t_cruise?: number;   // time before deceleration starts
    t_settle?: number;   // time after acceleration ends
    dt?: number;         // step size in seconds
    scenario?: CornerScenario;
}

export interface CornerSimResult {
    times: Float64Array;
    cmdX: Float64Array;
    cmdY: Float64Array;
    cmdXShaped: Float64Array;
    cmdYShaped: Float64Array;
    unshapedX: Float64Array;
    unshapedY: Float64Array;
    shapedX: Float64Array;
    shapedY: Float64Array;
    waypoints: [number, number][];
}

interface TrajectoryPhase {
    t_start: number;
    t_end: number;
    s_start: number;
    s_end: number;
    v_start: number;
    v_end: number;
    accel: number;
    segment_idx: number;
}

interface MotionState2D {
    position: [number, number];
    velocity: [number, number];
}

export function getJunctionVelocityLimit(
    u1: [number, number],
    u2: [number, number],
    v_scv: number,
    accel: number
): number {
    const cos_theta = u1[0] * u2[0] + u1[1] * u2[1];
    if (cos_theta > 0.999999) {
        return Infinity; // Straight line
    }
    if (cos_theta < -0.999999) {
        return 0; // Complete reversal
    }
    // Klipper's SCV-based junction deviation formula:
    // junction_deviation = (v_scv^2) / (accel * (sqrt(2) + 1))
    const junction_deviation = (v_scv * v_scv) / (accel * (Math.sqrt(2.0) + 1.0));
    // Klipper defines junction_cos_theta as the negated direction dot product.
    // With the direct dot product used here, its half-angle term is 1 + cos(theta).
    const sin_theta_d2 = Math.sqrt(0.5 * (1.0 + cos_theta));
    const R = (junction_deviation * sin_theta_d2) / (1.0 - sin_theta_d2);
    return Math.sqrt(accel * R);
}

export function simulateCornerRinging(params: CornerSimParams): CornerSimResult {
    const {
        f_x,
        f_y,
        damping_ratio,
        print_speed: V,
        accel: a,
        scv: v_scv_raw,
        shaper_x,
        shaper_y,
        t_cruise = 0.05,
        t_settle = 0.15,
        dt = 0.0005,
        scenario = 'x_to_y'
    } = params;

    // Safety clamps
    const V_clamped = Math.max(V, 1);
    const a_clamped = Math.max(a, 100);
    const v_scv = Math.min(v_scv_raw, V_clamped);
    const t_dec = Math.max(0, (V_clamped - v_scv) / a_clamped);
    const t_acc = Math.max(0, (V_clamped - v_scv) / a_clamped);

    // Compute segment lengths
    const L_0 = V_clamped * t_cruise + v_scv * t_dec + 0.5 * a_clamped * t_dec * t_dec;
    const L_1 = v_scv * t_acc + 0.5 * a_clamped * t_acc * t_acc + V_clamped * t_settle;

    let waypoints: [number, number][];
    if (scenario === 'x_to_y') {
        waypoints = [
            [-L_0, 0],
            [0, 0],
            [0, L_1]
        ];
    } else if (scenario === 'y_to_x') {
        waypoints = [
            [0, -L_0],
            [0, 0],
            [L_1, 0]
        ];
    } else if (scenario === 'moderate_zigzag') {
        waypoints = [
            [-L_0, 0],
            [0, 0],
            [6.0, 1.0],
            [12.0, -1.0],
            [18.0, 1.0],
            [24.0, -0.75],
            [30.0, 0],
            [30.0 + L_1, 0]
        ];
    } else { // worst-case zigzag
        waypoints = [
            [-L_0, 0],
            [0, 0],
            [2.0, 2.0],
            [5.0, -1.0],
            [7.0, 1.0],
            [8.5, -0.5],
            [9.5, 0.5],
            [10.25, -0.25],
            [10.75, 0.25],
            [11.0, 0],
            [11.0 + L_1, 0]
        ];
    }

    const M = waypoints.length - 1;
    const L = new Float64Array(M);
    const u = new Array<[number, number]>(M);
    for (let i = 0; i < M; i++) {
        const dx = waypoints[i+1][0] - waypoints[i][0];
        const dy = waypoints[i+1][1] - waypoints[i][1];
        L[i] = Math.hypot(dx, dy);
        u[i] = [dx / L[i], dy / L[i]];
    }

    const v_j = new Float64Array(M + 1);
    v_j[0] = V_clamped;
    v_j[M] = V_clamped;
    for (let i = 1; i < M; i++) {
        v_j[i] = Math.min(V_clamped, getJunctionVelocityLimit(u[i-1], u[i], v_scv, a_clamped));
    }

    // Backward pass
    const v_planned = new Float64Array(M + 1);
    v_planned[M] = v_j[M];
    for (let i = M - 1; i >= 0; i--) {
        v_planned[i] = Math.min(v_j[i], Math.sqrt(v_planned[i+1] * v_planned[i+1] + 2.0 * a_clamped * L[i]));
    }

    // Forward pass
    v_planned[0] = v_j[0];
    for (let i = 1; i <= M; i++) {
        v_planned[i] = Math.min(v_planned[i], Math.sqrt(v_planned[i-1] * v_planned[i-1] + 2.0 * a_clamped * L[i-1]));
    }

    // Phases generation
    const phases: TrajectoryPhase[] = [];
    let t_curr = 0;
    let s_curr = 0;
    for (let i = 0; i < M; i++) {
        const L_i = L[i];
        const v_start_i = v_planned[i];
        const v_end_i = v_planned[i+1];

        const v_peak = Math.sqrt((2.0 * a_clamped * L_i + v_start_i * v_start_i + v_end_i * v_end_i) / 2.0);
        if (v_peak <= V_clamped) {
            const t_acc_p = Math.max(0, (v_peak - v_start_i) / a_clamped);
            const d_acc_p = 0.5 * (v_start_i + v_peak) * t_acc_p;
            if (t_acc_p > 0) {
                phases.push({
                    t_start: t_curr,
                    t_end: t_curr + t_acc_p,
                    s_start: s_curr,
                    s_end: s_curr + d_acc_p,
                    v_start: v_start_i,
                    v_end: v_peak,
                    accel: a_clamped,
                    segment_idx: i
                });
                t_curr += t_acc_p;
                s_curr += d_acc_p;
            }

            const t_dec_p = Math.max(0, (v_peak - v_end_i) / a_clamped);
            const d_dec_p = 0.5 * (v_peak + v_end_i) * t_dec_p;
            if (t_dec_p > 0) {
                phases.push({
                    t_start: t_curr,
                    t_end: t_curr + t_dec_p,
                    s_start: s_curr,
                    s_end: s_curr + d_dec_p,
                    v_start: v_peak,
                    v_end: v_end_i,
                    accel: -a_clamped,
                    segment_idx: i
                });
                t_curr += t_dec_p;
                s_curr += d_dec_p;
            }
        } else {
            const t_acc_p = Math.max(0, (V_clamped - v_start_i) / a_clamped);
            const d_acc_p = 0.5 * (v_start_i + V_clamped) * t_acc_p;

            const t_dec_p = Math.max(0, (V_clamped - v_end_i) / a_clamped);
            const d_dec_p = 0.5 * (V_clamped + v_end_i) * t_dec_p;

            const d_cruise = Math.max(0, L_i - d_acc_p - d_dec_p);
            const t_cruise_phase = d_cruise / V_clamped;

            if (t_acc_p > 0) {
                phases.push({
                    t_start: t_curr,
                    t_end: t_curr + t_acc_p,
                    s_start: s_curr,
                    s_end: s_curr + d_acc_p,
                    v_start: v_start_i,
                    v_end: V_clamped,
                    accel: a_clamped,
                    segment_idx: i
                });
                t_curr += t_acc_p;
                s_curr += d_acc_p;
            }

            if (t_cruise_phase > 0) {
                phases.push({
                    t_start: t_curr,
                    t_end: t_curr + t_cruise_phase,
                    s_start: s_curr,
                    s_end: s_curr + d_cruise,
                    v_start: V_clamped,
                    v_end: V_clamped,
                    accel: 0,
                    segment_idx: i
                });
                t_curr += t_cruise_phase;
                s_curr += d_cruise;
            }

            if (t_dec_p > 0) {
                phases.push({
                    t_start: t_curr,
                    t_end: t_curr + t_dec_p,
                    s_start: s_curr,
                    s_end: s_curr + d_dec_p,
                    v_start: V_clamped,
                    v_end: v_end_i,
                    accel: -a_clamped,
                    segment_idx: i
                });
                t_curr += t_dec_p;
                s_curr += d_dec_p;
            }
        }
    }

    const t_max = t_curr;

    function getMotion2D(t: number): MotionState2D {
        if (t < 0) {
            const u0 = u[0];
            const v0 = v_planned[0];
            return {
                position: [waypoints[0][0] + v0 * t * u0[0], waypoints[0][1] + v0 * t * u0[1]],
                velocity: [v0 * u0[0], v0 * u0[1]],
            };
        }
        let activePhase: TrajectoryPhase | null = null;
        for (let j = 0; j < phases.length; j++) {
            if (t >= phases[j].t_start && t <= phases[j].t_end) {
                activePhase = phases[j];
                break;
            }
        }
        if (!activePhase) {
            const lastPhase = phases[phases.length - 1];
            const tau = t - lastPhase.t_end;
            const uLast = u[M - 1];
            const vLast = v_planned[M];
            return {
                position: [
                    waypoints[M][0] + vLast * tau * uLast[0],
                    waypoints[M][1] + vLast * tau * uLast[1]
                ],
                velocity: [vLast * uLast[0], vLast * uLast[1]],
            };
        }

        const tau = t - activePhase.t_start;
        const s_t = activePhase.s_start + activePhase.v_start * tau + 0.5 * activePhase.accel * tau * tau;
        const idx = activePhase.segment_idx;

        let s_seg_start = 0;
        for (let j = 0; j < idx; j++) {
            s_seg_start += L[j];
        }

        const dist_in_seg = s_t - s_seg_start;
        const ui = u[idx];
        const px = waypoints[idx][0] + dist_in_seg * ui[0];
        const py = waypoints[idx][1] + dist_in_seg * ui[1];
        const speed = activePhase.v_start + activePhase.accel * tau;
        return {
            position: [px, py],
            velocity: [speed * ui[0], speed * ui[1]],
        };
    }

    function getCmd2D(t: number): [number, number] {
        return getMotion2D(t).position;
    }

    function getCmdX(t: number): number {
        return getCmd2D(t)[0];
    }

    function getCmdY(t: number): number {
        return getCmd2D(t)[1];
    }

    function getCmdVelocity(t: number, axis: 'x' | 'y'): number {
        const velocity = getMotion2D(t).velocity;
        return axis === 'x' ? velocity[0] : velocity[1];
    }

    const num_steps = Math.floor(t_max / dt) + 1;

    // Output arrays
    const times = new Float64Array(num_steps);
    const cmdX = new Float64Array(num_steps);
    const cmdY = new Float64Array(num_steps);
    const cmdXShaped = new Float64Array(num_steps);
    const cmdYShaped = new Float64Array(num_steps);
    const unshapedX = new Float64Array(num_steps);
    const unshapedY = new Float64Array(num_steps);
    const shapedX = new Float64Array(num_steps);
    const shapedY = new Float64Array(num_steps);

    // Shaped command evaluation
    function getCmdShaped(t: number, axis: 'x' | 'y', shaper: Shaper | null): number {
        if (!shaper || !shaper.A || !shaper.T) {
            return axis === 'x' ? getCmdX(t) : getCmdY(t);
        }
        const { A, T } = shaper;
        let sum_A = 0;
        for (let j = 0; j < A.length; j++) sum_A += A[j];
        if (sum_A <= 0) {
            return axis === 'x' ? getCmdX(t) : getCmdY(t);
        }

        let val = 0;
        for (let j = 0; j < A.length; j++) {
            const cmdFunc = axis === 'x' ? getCmdX : getCmdY;
            val += (A[j] / sum_A) * cmdFunc(t - T[j]);
        }
        return val;
    }

    function getCmdShapedVelocity(t: number, axis: 'x' | 'y', shaper: Shaper | null): number {
        if (!shaper?.A || !shaper.T) {
            return getCmdVelocity(t, axis);
        }
        const { A, T } = shaper;
        let sum_A = 0;
        for (let j = 0; j < A.length; j++) sum_A += A[j];
        if (sum_A <= 0) {
            return getCmdVelocity(t, axis);
        }

        let val = 0;
        for (let j = 0; j < A.length; j++) {
            val += (A[j] / sum_A) * getCmdVelocity(t - T[j], axis);
        }
        return val;
    }

    // Natural frequencies & ODE coefficients
    const wn_x = 2.0 * Math.PI * f_x;
    const wn_y = 2.0 * Math.PI * f_y;
    const dr = Math.min(damping_ratio, 0.999);

    // Helper for RK4 step
    function rk4Step(
        u_val: number,
        v_val: number,
        wn: number,
        t: number,
        axis: 'x' | 'y',
        shaper: Shaper | null,
        isShaped: boolean
    ): [number, number] {
        const getCmdState = (timeVal: number) => {
            return {
                position: isShaped
                    ? getCmdShaped(timeVal, axis, shaper)
                    : (axis === 'x' ? getCmdX(timeVal) : getCmdY(timeVal)),
                velocity: isShaped
                    ? getCmdShapedVelocity(timeVal, axis, shaper)
                    : getCmdVelocity(timeVal, axis),
            };
        };

        const f = (u_v: number, v_v: number, cmd_pos: number, cmd_vel: number) => {
            // Structural damping acts on nozzle motion relative to the commanded base.
            // Constant-velocity travel therefore has zero modal deflection.
            const accel_val = -2.0 * dr * wn * (v_v - cmd_vel) - wn * wn * (u_v - cmd_pos);
            return [v_v, accel_val];
        };

        const c1 = getCmdState(t);
        const c2 = getCmdState(t + 0.5 * dt);
        const c3 = getCmdState(t + dt);

        const k1 = f(u_val, v_val, c1.position, c1.velocity);
        const k2 = f(u_val + 0.5 * dt * k1[0], v_val + 0.5 * dt * k1[1], c2.position, c2.velocity);
        const k3 = f(u_val + 0.5 * dt * k2[0], v_val + 0.5 * dt * k2[1], c2.position, c2.velocity);
        const k4 = f(u_val + dt * k3[0], v_val + dt * k3[1], c3.position, c3.velocity);

        const u_next = u_val + (dt / 6.0) * (k1[0] + 2.0 * k2[0] + 2.0 * k3[0] + k4[0]);
        const v_next = v_val + (dt / 6.0) * (k1[1] + 2.0 * k2[1] + 2.0 * k3[1] + k4[1]);

        return [u_next, v_next];
    }

    const x_cmd_0 = getCmdX(0);
    const x_init = x_cmd_0;
    const vx_init = getCmdVelocity(0, 'x');

    const y_cmd_0 = getCmdY(0);
    const y_init = y_cmd_0;
    const vy_init = getCmdVelocity(0, 'y');

    const x_cmd_shaped_0 = getCmdShaped(0, 'x', shaper_x);
    const x_shaped_init = x_cmd_shaped_0;
    const vx_shaped_init = getCmdShapedVelocity(0, 'x', shaper_x);

    const y_shaped_init = getCmdShaped(0, 'y', shaper_y);
    const vy_shaped_init = getCmdShapedVelocity(0, 'y', shaper_y);

    // Running the simulation
    let u_x = x_init;
    let v_x = vx_init;
    let u_y = y_init;
    let v_y = vy_init;

    let u_xs = x_shaped_init;
    let v_xs = vx_shaped_init;
    let u_ys = y_shaped_init;
    let v_ys = vy_shaped_init;

    for (let i = 0; i < num_steps; i++) {
        const t = i * dt;
        times[i] = t;

        // Command values
        cmdX[i] = getCmdX(t);
        cmdY[i] = getCmdY(t);
        cmdXShaped[i] = getCmdShaped(t, 'x', shaper_x);
        cmdYShaped[i] = getCmdShaped(t, 'y', shaper_y);

        // Store current position state
        unshapedX[i] = u_x;
        unshapedY[i] = u_y;
        shapedX[i] = u_xs;
        shapedY[i] = u_ys;

        // RK4 integration step (if not the last step)
        if (i < num_steps - 1) {
            // Unshaped X & Y
            const next_x = rk4Step(u_x, v_x, wn_x, t, 'x', null, false);
            u_x = next_x[0];
            v_x = next_x[1];

            const next_y = rk4Step(u_y, v_y, wn_y, t, 'y', null, false);
            u_y = next_y[0];
            v_y = next_y[1];

            // Shaped X & Y
            const next_xs = rk4Step(u_xs, v_xs, wn_x, t, 'x', shaper_x, true);
            u_xs = next_xs[0];
            v_xs = next_xs[1];

            const next_ys = rk4Step(u_ys, v_ys, wn_y, t, 'y', shaper_y, true);
            u_ys = next_ys[0];
            v_ys = next_ys[1];
        }
    }

    return {
        times,
        cmdX,
        cmdY,
        cmdXShaped,
        cmdYShaped,
        unshapedX,
        unshapedY,
        shapedX,
        shapedY,
        waypoints
    };
}
