/**
 * SignalDataStore — Typed array storage for signal time-series data.
 *
 * Pre-allocated Float64Array (timestamps) and Float32Array (values)
 * with ring-buffer-style growth. Designed for zero-GC append in
 * hot measurement loops.
 */

const DEFAULT_CAPACITY = 100_000;
const GROWTH_FACTOR = 2;

/** Result of a nearest-sample binary search lookup. */
export interface NearestSampleResult {
  index: number;
  timestamp: number;
  value: number;
}

export class SignalDataStore {
  private _timestamps: Float64Array;
  private _values: Float32Array;
  private _length = 0;
  private _capacity: number;

  /**
   * Number of data points appended since the last GPU sync.
   * Used by the visualization engine for incremental GPU upload.
   */
  private _pushedSinceSync = 0;

  constructor(capacity: number = DEFAULT_CAPACITY) {
    this._capacity = capacity;
    this._timestamps = new Float64Array(capacity);
    this._values = new Float32Array(capacity);
  }

  /** Number of data points currently stored. */
  get length(): number {
    return this._length;
  }

  /** Current buffer capacity (may grow on append). */
  get capacity(): number {
    return this._capacity;
  }

  /** Number of points appended since last markSynced() call. */
  get pushedSinceSync(): number {
    return this._pushedSinceSync;
  }

  /** Reset the pushed counter after GPU sync. */
  markSynced(): void {
    this._pushedSinceSync = 0;
  }

  /** Read-only view of stored timestamps (sliced to length). */
  get timestamps(): Float64Array {
    return this._timestamps.subarray(0, this._length);
  }

  /** Read-only view of stored values (sliced to length). */
  get values(): Float32Array {
    return this._values.subarray(0, this._length);
  }

  /**
   * Append a single data point. O(1) amortized — grows buffer
   * when capacity is exceeded.
   */
  append(timestamp: number, value: number): void {
    if (this._length >= this._capacity) {
      this._grow();
    }
    this._timestamps[this._length] = timestamp;
    this._values[this._length] = value;
    this._length++;
    this._pushedSinceSync++;
  }

  /**
   * Bulk append from typed arrays. More efficient than repeated
   * single appends for batch data ingestion.
   */
  appendBatch(timestamps: Float64Array, values: Float32Array): void {
    const count = Math.min(timestamps.length, values.length);
    if (count === 0) return;

    while (this._length + count > this._capacity) {
      this._grow();
    }

    this._timestamps.set(timestamps.subarray(0, count), this._length);
    this._values.set(values.subarray(0, count), this._length);
    this._length += count;
    this._pushedSinceSync += count;
  }

  /**
   * Return data points within [startTime, endTime].
   * Uses binary search for O(log n) viewport culling.
   */
  getRange(startTime: number, endTime: number): { timestamps: Float64Array; values: Float32Array } {
    if (this._length === 0) {
      return { timestamps: new Float64Array(0), values: new Float32Array(0) };
    }

    const startIdx = this._lowerBound(startTime);
    const endIdx = this._upperBound(endTime);

    if (startIdx >= endIdx) {
      return { timestamps: new Float64Array(0), values: new Float32Array(0) };
    }

    return {
      timestamps: this._timestamps.subarray(startIdx, endIdx),
      values: this._values.subarray(startIdx, endIdx),
    };
  }

  /**
   * Binary search O(log n) to find the nearest actual data sample
   * to the given query timestamp. No interpolation — returns the
   * real sample with the smallest absolute time difference.
   */
  findNearestSample(queryTime: number): NearestSampleResult | null {
    if (this._length === 0) return null;

    // _lowerBound gives the first index where timestamp >= queryTime
    const idx = this._lowerBound(queryTime);

    // Edge cases: query is before all data or after all data
    if (idx === 0) {
      return { index: 0, timestamp: this._timestamps[0], value: this._values[0] };
    }
    if (idx >= this._length) {
      const last = this._length - 1;
      return { index: last, timestamp: this._timestamps[last], value: this._values[last] };
    }

    // Compare the candidate at idx with the one before it
    const diffBefore = queryTime - this._timestamps[idx - 1];
    const diffAfter = this._timestamps[idx] - queryTime;

    if (diffBefore <= diffAfter) {
      const i = idx - 1;
      return { index: i, timestamp: this._timestamps[i], value: this._values[i] };
    }
    return { index: idx, timestamp: this._timestamps[idx], value: this._values[idx] };
  }

  /** Reset store to empty without deallocating buffers. */
  clear(): void {
    this._length = 0;
    this._pushedSinceSync = 0;
  }

  /** Binary search: first index where timestamp >= target. */
  private _lowerBound(target: number): number {
    let lo = 0;
    let hi = this._length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this._timestamps[mid] < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  /** Binary search: first index where timestamp > target. */
  private _upperBound(target: number): number {
    let lo = 0;
    let hi = this._length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this._timestamps[mid] <= target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  /** Double the buffer capacity, copying existing data. */
  private _grow(): void {
    const newCapacity = this._capacity * GROWTH_FACTOR;
    const newTimestamps = new Float64Array(newCapacity);
    const newValues = new Float32Array(newCapacity);
    newTimestamps.set(this._timestamps.subarray(0, this._length));
    newValues.set(this._values.subarray(0, this._length));
    this._timestamps = newTimestamps;
    this._values = newValues;
    this._capacity = newCapacity;
  }
}
