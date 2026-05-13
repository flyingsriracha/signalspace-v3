/**
 * BisectAnalyzer — Component 22 (Signal Discovery)
 *
 * Binary search tool for narrowing down which CAN ID carries a target signal.
 * Partitions CAN IDs into subsets for selective replay, asking the user to
 * confirm which subset contains the target behavior.
 *
 * Algorithm (inspired by SavvyCAN bisectwindow.cpp):
 *   1. Start with all unique CAN IDs from the frame set
 *   2. Split into two halves (group A / group B)
 *   3. User confirms which half contains the target signal
 *   4. Repeat until narrowed to 1–2 CAN IDs
 *
 * Requirement 29.7: bisect analysis tool that helps narrow down which CAN ID
 * carries a specific signal by selectively replaying subsets of recorded traffic.
 */

// ---------------------------------------------------------------------------
// BisectSession — tracks state of an ongoing bisection
// ---------------------------------------------------------------------------

export interface BisectPartition {
  groupA: number[];
  groupB: number[];
}

export class BisectSession {
  private remaining: number[];
  private step: number;

  constructor(canIds: number[]) {
    if (canIds.length === 0) {
      throw new Error('Cannot start bisect session with empty CAN ID list');
    }
    // Deduplicate and sort for deterministic partitioning
    this.remaining = [...new Set(canIds)].sort((a, b) => a - b);
    this.step = 0;
  }

  /**
   * Get the current partition of remaining CAN IDs into two groups.
   * Group A is the first half, group B is the second half.
   */
  getCurrentPartition(): BisectPartition {
    const mid = Math.ceil(this.remaining.length / 2);
    return {
      groupA: this.remaining.slice(0, mid),
      groupB: this.remaining.slice(mid),
    };
  }

  /**
   * User confirms which group contains the target signal.
   * Narrows the remaining set to the selected group.
   *
   * @throws Error if session is already complete
   */
  selectGroup(group: 'A' | 'B'): void {
    if (this.isComplete()) {
      throw new Error('Bisect session is already complete');
    }

    const { groupA, groupB } = this.getCurrentPartition();
    this.remaining = group === 'A' ? groupA : groupB;
    this.step++;
  }

  /**
   * Returns true when narrowed to 1–2 CAN IDs (no further bisection useful).
   */
  isComplete(): boolean {
    return this.remaining.length <= 2;
  }

  /**
   * Get the final narrowed CAN IDs.
   */
  getResult(): number[] {
    return [...this.remaining];
  }

  /**
   * Current step number (0-based, increments after each selectGroup call).
   */
  getStep(): number {
    return this.step;
  }

  /**
   * Total number of remaining CAN IDs in the current working set.
   */
  getRemainingCount(): number {
    return this.remaining.length;
  }
}

// ---------------------------------------------------------------------------
// BisectAnalyzer — factory for bisect sessions
// ---------------------------------------------------------------------------

export class BisectAnalyzer {
  /**
   * Initialize a new bisection session with the given CAN IDs.
   * IDs are deduplicated and sorted for deterministic behavior.
   *
   * @param canIds - Array of CAN IDs to bisect (must be non-empty)
   * @returns A new BisectSession
   */
  start(canIds: number[]): BisectSession {
    return new BisectSession(canIds);
  }

  /**
   * Convenience: split CAN IDs into two subsets (stateless, single-step).
   * Matches the design doc interface.
   */
  createSubsets(canIds: number[]): [number[], number[]] {
    const sorted = [...new Set(canIds)].sort((a, b) => a - b);
    const mid = Math.ceil(sorted.length / 2);
    return [sorted.slice(0, mid), sorted.slice(mid)];
  }

  /**
   * Convenience: narrow down CAN IDs based on user confirmation (stateless).
   * Matches the design doc interface.
   *
   * @param canIds - Current set of CAN IDs
   * @param userConfirmedPresent - true if target is in the first half (group A)
   */
  narrowDown(canIds: number[], userConfirmedPresent: boolean): number[] {
    const [groupA, groupB] = this.createSubsets(canIds);
    return userConfirmedPresent ? groupA : groupB;
  }
}
