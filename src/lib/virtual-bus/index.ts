/**
 * Virtual Bus — Component 20
 *
 * Barrel export for the in-browser virtual CAN bus module.
 */

export type {
  // Simulation patterns
  SimulationPattern,
  RampPattern,
  SinePattern,
  RandomPattern,
  StepPattern,

  // Signal & message config
  SignalSimConfig,
  SimulatedMessage,

  // Noise & top-level config
  NoiseConfig,
  VirtualBusConfig,

  // Worker communication
  VirtualBusWorkerCommand,
  StartCommand,
  StopCommand,
  InjectCommand,
  UpdateConfigCommand,

  VirtualBusWorkerEvent,
  FrameEvent,
  ErrorEvent,
  StartedEvent,
  StoppedEvent,
} from './types';

export {
  VirtualBusEngine,
  generateSignalValue,
  generateFrame,
  shouldDrop,
  shouldInjectError,
  shouldBusOff,
  createBusError,
} from './engine';

export { loadDBC } from './dbc-loader';

export {
  encodeSignalValue,
  encodeSignalIntel,
  encodeSignalMotorola,
  toUnsigned,
} from './signal-encoder';

export type { SignalScenario } from './signal-generator';
export { SIGNAL_SCENARIOS, getScenario } from './signal-generator';
