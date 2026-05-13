/**
 * Spring Physics Simulation — Component 8 (Task 11.3)
 *
 * Damped spring simulation for fluid pan/zoom easing.
 * Uses semi-implicit Euler integration for stability.
 *
 * Physics model:
 *   F = -stiffness * displacement - damping * velocity
 *   acceleration = F / mass
 *
 * Requirements: 10.5
 */

/** Threshold below which the spring is considered settled. */
const SETTLE_DISPLACEMENT = 0.001;
const SETTLE_VELOCITY = 0.001;

export class SpringSimulation {
  private _stiffness: number;
  private _damping: number;
  private _mass: number;

  private _position: number;
  private _velocity: number;
  private _target: number;

  constructor(
    initialPosition = 0,
    stiffness = 170,
    damping = 26,
    mass = 1,
  ) {
    this._stiffness = stiffness;
    this._damping = damping;
    this._mass = mass;
    this._position = initialPosition;
    this._velocity = 0;
    this._target = initialPosition;
  }

  /** Set the target value the spring should converge to. */
  setTarget(target: number): void {
    this._target = target;
  }

  /**
   * Advance the simulation by `dt` seconds using semi-implicit Euler.
   * Returns the current position after the step.
   */
  step(dt: number): number {
    const displacement = this._position - this._target;
    const force = -this._stiffness * displacement - this._damping * this._velocity;
    const acceleration = force / this._mass;

    // Semi-implicit Euler: update velocity first, then position
    this._velocity += acceleration * dt;
    this._position += this._velocity * dt;

    return this._position;
  }

  /** Returns true when the spring has converged (velocity and displacement below threshold). */
  isSettled(): boolean {
    const displacement = Math.abs(this._position - this._target);
    return displacement < SETTLE_DISPLACEMENT && Math.abs(this._velocity) < SETTLE_VELOCITY;
  }

  /** Current position value. */
  getValue(): number {
    return this._position;
  }

  /** Current velocity. */
  getVelocity(): number {
    return this._velocity;
  }

  /** Reset to a specific position with zero velocity. Target is also set to the position. */
  reset(position: number): void {
    this._position = position;
    this._velocity = 0;
    this._target = position;
  }
}
