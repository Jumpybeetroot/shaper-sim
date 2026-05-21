import type { Shaper } from './shaperLogic';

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
        dt = 0.0005
    } = params;

    // Safety clamps
    const V_clamped = Math.max(V, 1);
    const a_clamped = Math.max(a, 100);
    const v_scv = Math.min(v_scv_raw, V_clamped);
    const t_dec = Math.max(0, (V_clamped - v_scv) / a_clamped);
    const t_acc = Math.max(0, (V_clamped - v_scv) / a_clamped);
    const t_corner = t_cruise + t_dec;
    const t_max = t_corner + t_acc + t_settle;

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

    // X command analytical function
    function getCmdX(t: number): number {
        const tau = t - t_corner;
        if (tau >= 0) {
            return 0;
        } else if (tau >= -t_dec) {
            return v_scv * tau - 0.5 * a_clamped * tau * tau;
        } else {
            const x_dec_start = -v_scv * t_dec - 0.5 * a_clamped * t_dec * t_dec;
            return x_dec_start + V_clamped * (tau + t_dec);
        }
    }

    // Y command analytical function
    function getCmdY(t: number): number {
        const tau = t - t_corner;
        if (tau < 0) {
            return 0;
        } else if (tau < t_acc) {
            return v_scv * tau + 0.5 * a_clamped * tau * tau;
        } else {
            const y_acc_end = v_scv * t_acc + 0.5 * a_clamped * t_acc * t_acc;
            return y_acc_end + V_clamped * (tau - t_acc);
        }
    }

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

    // Natural frequencies & ODE coefficients
    const wn_x = 2.0 * Math.PI * f_x;
    const wn_y = 2.0 * Math.PI * f_y;
    const dr = Math.min(damping_ratio, 0.999);

    // Helper for RK4 step
    function rk4Step(
        u: number,
        v: number,
        wn: number,
        t: number,
        axis: 'x' | 'y',
        shaper: Shaper | null,
        isShaped: boolean
    ): [number, number] {
        const getCmd = (timeVal: number) => {
            return isShaped ? getCmdShaped(timeVal, axis, shaper) : (axis === 'x' ? getCmdX(timeVal) : getCmdY(timeVal));
        };

        const f = (u_val: number, v_val: number, cmd_val: number) => {
            const accel_val = -2.0 * dr * wn * v_val - wn * wn * (u_val - cmd_val);
            return [v_val, accel_val];
        };

        const c1 = getCmd(t);
        const c2 = getCmd(t + 0.5 * dt);
        const c3 = getCmd(t + dt);

        const k1 = f(u, v, c1);
        const k2 = f(u + 0.5 * dt * k1[0], v + 0.5 * dt * k1[1], c2);
        const k3 = f(u + 0.5 * dt * k2[0], v + 0.5 * dt * k2[1], c2);
        const k4 = f(u + dt * k3[0], v + dt * k3[1], c3);

        const u_next = u + (dt / 6.0) * (k1[0] + 2.0 * k2[0] + 2.0 * k3[0] + k4[0]);
        const v_next = v + (dt / 6.0) * (k1[1] + 2.0 * k2[1] + 2.0 * k3[1] + k4[1]);

        return [u_next, v_next];
    }

    // Steady-state lag for tracking a moving command: x_ss = x_cmd - (2ζ/ωₙ)·v_cmd
    const commandVelocityAt = (cmdAt: (t: number) => number): number => {
        const dt0 = 1e-5;
        return (cmdAt(dt0) - cmdAt(0)) / dt0;
    };

    const cmdXAt = (t: number) => getCmdX(t);
    const cmdYAt = (t: number) => getCmdY(t);
    const cmdXShapedAt = (t: number) => getCmdShaped(t, 'x', shaper_x);
    const cmdYShapedAt = (t: number) => getCmdShaped(t, 'y', shaper_y);

    const vx_cmd_0 = commandVelocityAt(cmdXAt);
    const vy_cmd_0 = commandVelocityAt(cmdYAt);
    const vx_shaped_cmd_0 = commandVelocityAt(cmdXShapedAt);
    const vy_shaped_cmd_0 = commandVelocityAt(cmdYShapedAt);

    const x_cmd_0 = getCmdX(0);
    const x_init = x_cmd_0 - (2.0 * dr / wn_x) * vx_cmd_0;
    const vx_init = vx_cmd_0;

    const y_cmd_0 = getCmdY(0);
    const y_init = y_cmd_0 - (2.0 * dr / wn_y) * vy_cmd_0;
    const vy_init = vy_cmd_0;

    const x_cmd_shaped_0 = getCmdShaped(0, 'x', shaper_x);
    const x_shaped_init = x_cmd_shaped_0 - (2.0 * dr / wn_x) * vx_shaped_cmd_0;
    const vx_shaped_init = vx_shaped_cmd_0;

    const y_shaped_init = getCmdShaped(0, 'y', shaper_y) - (2.0 * dr / wn_y) * vy_shaped_cmd_0;
    const vy_shaped_init = vy_shaped_cmd_0;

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
        shapedY
    };
}
