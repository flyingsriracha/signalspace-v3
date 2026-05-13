/**
 * Example Script Library
 *
 * Pre-built scripts demonstrating common SignalSpace automation patterns.
 * Each example includes a title, description, and code string.
 *
 * Requirements: 18.6
 */

export interface ExampleScript {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly code: string;
}

export const EXAMPLE_SCRIPTS: readonly ExampleScript[] = [
  {
    id: 'cyclic-transmission',
    title: 'Cyclic Transmission',
    description: 'Sends a CAN frame every 100 ms',
    code: `// Cyclic Transmission — send a CAN frame every 100 ms
ss.log('Starting cyclic transmission...');

let counter = 0;

ss.setTimer(100, () => {
  const data = [counter & 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
  ss.sendFrame(0x123, data);
  counter++;
  ss.log('Sent frame #' + counter);
}, true);
`,
  },
  {
    id: 'dtc-polling',
    title: 'DTC Polling',
    description: 'Reads DTCs every 5 seconds',
    code: `// DTC Polling — read diagnostic trouble codes every 5 seconds
ss.log('Starting DTC polling...');

ss.setTimer(5000, () => {
  // UDS ReadDTCInformation (0x19), sub-function 0x02
  const request = [0x19, 0x02, 0xff, 0xff, 0xff];
  ss.sendFrame(0x7DF, request);
  ss.log('Sent DTC read request');
}, true);

ss.onFrameReceived((frame) => {
  // Check for positive response (0x59)
  if (frame.data && frame.data[0] === 0x59) {
    ss.log('DTC response received: ' + Array.from(frame.data).map(b => b.toString(16).padStart(2, '0')).join(' '));
  }
});
`,
  },
  {
    id: 'parameter-sweep',
    title: 'Parameter Sweep',
    description: 'Writes XCP parameter values in a ramp pattern',
    code: `// Parameter Sweep — ramp an XCP parameter from 0 to 255
ss.log('Starting parameter sweep...');

const address = 0x1000;
let value = 0;

ss.setTimer(200, () => {
  ss.writeXCPParam(address, value);
  ss.log('Set param @0x' + address.toString(16) + ' = ' + value);
  value = (value + 5) % 256;
}, true);
`,
  },
  {
    id: 'data-triggered-recording',
    title: 'Data-Triggered Recording',
    description: 'Starts recording when a signal exceeds a threshold',
    code: `// Data-Triggered Recording — record when EngineRPM > 3000
ss.log('Waiting for EngineRPM > 3000 to start recording...');

let recording = false;

ss.onSignalChanged('EngineRPM', (value) => {
  if (value > 3000 && !recording) {
    ss.startRecording();
    recording = true;
    ss.log('Recording started — EngineRPM = ' + value);
  } else if (value <= 3000 && recording) {
    ss.stopRecording();
    recording = false;
    ss.log('Recording stopped — EngineRPM = ' + value);
  }
});
`,
  },
] as const;
