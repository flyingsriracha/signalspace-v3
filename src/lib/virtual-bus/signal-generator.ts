/**
 * Signal Generator — Realistic automotive signal presets
 *
 * Generates VirtualBusConfig presets with real DBC signal definitions
 * sourced from reference libraries (SavvyCAN: LeafPowertrainBus.dbc,
 * bms.dbc, ThinkCity.dbc). All signals use proper bit positions,
 * factors, offsets, and byte orders for DBC-based encoding via
 * encodeSignalValue() — no float32 fallback.
 *
 * Reference: others/libs/SavvyCAN/examples/*.dbc
 */

import type {
  VirtualBusConfig,
  SimulatedMessage,
  SignalSimConfig,
  SimulationPattern,
} from './types';

// ---------------------------------------------------------------------------
// Scenario type
// ---------------------------------------------------------------------------

export interface SignalScenario {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** Build the VirtualBusConfig for this scenario */
  build: () => VirtualBusConfig;
}

// ---------------------------------------------------------------------------
// Helper: build a signal config with DBC metadata
// ---------------------------------------------------------------------------

function sig(
  signalName: string,
  pattern: SimulationPattern,
  minValue: number,
  maxValue: number,
  startBit: number,
  bitLength: number,
  byteOrder: 'intel' | 'motorola',
  factor: number,
  offset: number,
  isSigned = false,
): SignalSimConfig {
  return {
    signalName,
    pattern,
    minValue,
    maxValue,
    startBit,
    bitLength,
    byteOrder,
    factor,
    offset,
    isSigned,
  };
}

function msg(
  messageId: number,
  dlc: number,
  cycleTimeMs: number,
  signals: SignalSimConfig[],
  isFD = false,
): SimulatedMessage {
  return {
    messageId,
    extended: messageId > 0x7FF,
    dlc,
    cycleTimeMs,
    signals,
    isFD,
  };
}

// ---------------------------------------------------------------------------
// Scenario 1: EV Powertrain (Nissan Leaf — LeafPowertrainBus.dbc)
// ---------------------------------------------------------------------------

function buildEVPowertrain(): VirtualBusConfig {
  return {
    busId: 'gen-ev-powertrain',
    name: 'EV Powertrain (Leaf)',
    channelCount: 2,
    active: true,
    noise: { errorRate: 0.001, busOffProbability: 0, dropRate: 0.002 },
    messages: [
      // BO_ 474 InverterStatus: 8 Inverter
      // SG_ Voltage : 0|8@1+ (1,0)
      // SG_ Amps : 18|11@0- (0.5,0)
      // SG_ RPM : 39|16@0- (0.5,0)
      msg(0x1DA, 8, 20, [
        sig('InvVoltage', { type: 'sine', frequencyHz: 0.02 }, 280, 403, 0, 8, 'intel', 1, 0),
        sig('InvAmps', { type: 'sine', frequencyHz: 0.15 }, -200, 200, 18, 11, 'motorola', 0.5, 0, true),
        sig('MotorRPM', { type: 'sine', frequencyHz: 0.3 }, -8000, 8000, 39, 16, 'motorola', 0.5, 0, true),
      ]),

      // BO_ 475 BatteryStatus: 8 LBC
      // SG_ BattCurrent : 7|11@0- (0.5,0)
      // SG_ BattVoltage : 23|10@0+ (0.5,0)
      msg(0x1DB, 8, 100, [
        sig('BattCurrent', { type: 'sine', frequencyHz: 0.1 }, -100, 100, 7, 11, 'motorola', 0.5, 0, true),
        sig('BattVoltage', { type: 'ramp', periodMs: 60000 }, 300, 403, 23, 10, 'motorola', 0.5, 0),
      ]),

      // BO_ 644 WheelSpeeds: 8 VCM
      // SG_ LeftWheel : 7|16@0+ (1,0)
      // SG_ RightWheel : 23|16@0+ (1,0)
      msg(0x284, 8, 50, [
        sig('WheelSpeedFL', { type: 'sine', frequencyHz: 0.08 }, 0, 1800, 7, 16, 'motorola', 1, 0),
        sig('WheelSpeedFR', { type: 'sine', frequencyHz: 0.08 }, 0, 1800, 23, 16, 'motorola', 1, 0),
      ]),

      // BO_ 1370 InverterStatus2: 8 Inverter
      // SG_ InvBoardTemp : 8|8@1+ (0.5,0)
      // SG_ IGBTTemp : 16|8@1+ (0.5,0)
      // SG_ MotorTemp : 40|8@1+ (0.5,0)
      msg(0x55A, 8, 500, [
        sig('InvBoardTemp', { type: 'ramp', periodMs: 120000 }, 25, 65, 8, 8, 'intel', 0.5, 0),
        sig('IGBTTemp', { type: 'ramp', periodMs: 90000 }, 30, 85, 16, 8, 'intel', 0.5, 0),
        sig('MotorTemp', { type: 'sine', frequencyHz: 0.01 }, 40, 95, 40, 8, 'intel', 0.5, 0),
      ]),

      // BO_ 468 Ctrl1: 8 VCM
      // SG_ RequestedTorque : 23|12@0- (1,0)
      msg(0x1D4, 8, 20, [
        sig('RequestedTorque', { type: 'sine', frequencyHz: 0.25 }, -2048, 2047, 23, 12, 'motorola', 1, 0, true),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Scenario 2: BMS Monitoring (bms.dbc — EVTV BMS)
// ---------------------------------------------------------------------------

function buildBMSMonitoring(): VirtualBusConfig {
  return {
    busId: 'gen-bms-monitor',
    name: 'BMS Monitoring (EVTV)',
    channelCount: 2,
    active: true,
    noise: { errorRate: 0, busOffProbability: 0, dropRate: 0 },
    messages: [
      // BO_ 1542 BMS_STATUS: 8 EVTVBMS
      // SG_ PACKVOLTS : 0|16@1+ (0.01,0) "V"
      // SG_ PACKAMPS : 16|16@1- (0.01,0) "A"
      // SG_ STATEOFCHARGE : 39|8@0+ (0.392,0) "%"
      msg(0x606, 8, 200, [
        sig('PackVoltage', { type: 'sine', frequencyHz: 0.02 }, 300, 403, 0, 16, 'intel', 0.01, 0),
        sig('PackCurrent', { type: 'sine', frequencyHz: 0.1 }, -150, 150, 16, 16, 'intel', 0.01, 0, true),
        sig('StateOfCharge', { type: 'ramp', periodMs: 300000 }, 20, 95, 39, 8, 'motorola', 0.392, 0),
      ]),

      // BO_ 1543 BMS_QUADVOLTS: 8 EVTVBMS
      // SG_ QUAD1-4 : 0/16/32/48|16@1+ (0.01,0) "V"
      msg(0x607, 8, 500, [
        sig('QuadVolt1', { type: 'sine', frequencyHz: 0.015 }, 75, 101, 0, 16, 'intel', 0.01, 0),
        sig('QuadVolt2', { type: 'sine', frequencyHz: 0.017 }, 75, 101, 16, 16, 'intel', 0.01, 0),
        sig('QuadVolt3', { type: 'sine', frequencyHz: 0.013 }, 75, 101, 32, 16, 'intel', 0.01, 0),
        sig('QuadVolt4', { type: 'sine', frequencyHz: 0.019 }, 75, 101, 48, 16, 'intel', 0.01, 0),
      ]),

      // BO_ 1544 BMS_CELLVOLTS: 8 EVTVBMS
      // SG_ AVGVOLT1-4 : 0/16/32/48|16@1+ (0.001,0) "V"
      msg(0x608, 8, 1000, [
        sig('CellVoltAvg1', { type: 'sine', frequencyHz: 0.005 }, 3.2, 4.15, 0, 16, 'intel', 0.001, 0),
        sig('CellVoltAvg2', { type: 'sine', frequencyHz: 0.006 }, 3.2, 4.15, 16, 16, 'intel', 0.001, 0),
        sig('CellVoltAvg3', { type: 'sine', frequencyHz: 0.004 }, 3.2, 4.15, 32, 16, 'intel', 0.001, 0),
        sig('CellVoltAvg4', { type: 'sine', frequencyHz: 0.007 }, 3.2, 4.15, 48, 16, 'intel', 0.001, 0),
      ]),

      // BO_ 1545 BMS_TEMPS: 8 EVTVBMS
      // SG_ TEMP1-4 : 0/16/32/48|16@1+ (0.1,0) "C"
      msg(0x609, 8, 2000, [
        sig('BattTemp1', { type: 'sine', frequencyHz: 0.003 }, 18, 42, 0, 16, 'intel', 0.1, 0),
        sig('BattTemp2', { type: 'sine', frequencyHz: 0.004 }, 18, 42, 16, 16, 'intel', 0.1, 0),
        sig('BattTemp3', { type: 'sine', frequencyHz: 0.0035 }, 18, 42, 32, 16, 'intel', 0.1, 0),
        sig('BattTemp4', { type: 'sine', frequencyHz: 0.0045 }, 18, 42, 48, 16, 'intel', 0.1, 0),
      ]),

      // BO_ 521 SYS_STATUS: 8 INVERTER
      // SG_ ACTUAL_TORQUE : 0|16@1+ (0.1,-3212.8) "Nm"
      // SG_ DCVOLTS : 16|16@1+ (0.1,-3212.8) "V"
      // SG_ DCAMPS : 32|16@1+ (0.1,-3212.8) "A"
      // SG_ SHAFT_SPEED : 48|16@1+ (0.5,-16064) "RPM"
      msg(0x209, 8, 50, [
        sig('ActualTorque', { type: 'sine', frequencyHz: 0.2 }, -200, 200, 0, 16, 'intel', 0.1, -3212.8),
        sig('DCBusVoltage', { type: 'sine', frequencyHz: 0.02 }, 280, 400, 16, 16, 'intel', 0.1, -3212.8),
        sig('DCBusCurrent', { type: 'sine', frequencyHz: 0.15 }, -300, 300, 32, 16, 'intel', 0.1, -3212.8),
        sig('ShaftSpeed', { type: 'sine', frequencyHz: 0.3 }, 0, 8000, 48, 16, 'intel', 0.5, -16064),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Scenario 3: ICE Vehicle (ThinkCity-inspired + standard OBD-II PIDs)
// Uses standard OBD-II CAN IDs and SAE J1979 signal layouts
// ---------------------------------------------------------------------------

function buildICEVehicle(): VirtualBusConfig {
  return {
    busId: 'gen-ice-vehicle',
    name: 'ICE Vehicle (OBD-II)',
    channelCount: 2,
    active: true,
    noise: { errorRate: 0.002, busOffProbability: 0, dropRate: 0.005 },
    messages: [
      // Engine ECU — BO_ 0x7E8 (OBD response)
      // EngineRPM: PID 0x0C, 16-bit, factor 0.25, 0–16383.75 rpm
      // CoolantTemp: PID 0x05, 8-bit, offset -40, 0–215°C
      // ThrottlePos: PID 0x11, 8-bit, factor 100/255, 0–100%
      msg(0x7E8, 8, 20, [
        sig('EngineRPM', { type: 'sine', frequencyHz: 0.4 }, 800, 6500, 0, 16, 'intel', 0.25, 0),
        sig('CoolantTemp', { type: 'ramp', periodMs: 120000 }, 60, 105, 16, 8, 'intel', 1, -40),
        sig('ThrottlePos', { type: 'sine', frequencyHz: 0.6 }, 0, 100, 24, 8, 'intel', 0.392157, 0),
      ]),

      // Transmission ECU
      // VehicleSpeed: PID 0x0D, 16-bit, factor 0.01, 0–655.35 km/h
      // GearPosition: 3-bit, 0–6
      msg(0x7E9, 8, 50, [
        sig('VehicleSpeed', { type: 'sine', frequencyHz: 0.08 }, 0, 220, 0, 16, 'intel', 0.01, 0),
        sig('GearPosition', { type: 'step', stepValues: [1, 2, 3, 4, 5, 4, 3], intervalMs: 5000 }, 0, 6, 16, 3, 'intel', 1, 0),
      ]),

      // Chassis — ABS/ESP
      // WheelSpeed FL/FR/RL/RR: 13-bit each, factor 0.0625, km/h
      msg(0x4B0, 8, 20, [
        sig('WheelSpeedFL', { type: 'sine', frequencyHz: 0.08 }, 0, 260, 0, 13, 'intel', 0.0625, 0),
        sig('WheelSpeedFR', { type: 'sine', frequencyHz: 0.08 }, 0, 260, 16, 13, 'intel', 0.0625, 0),
        sig('WheelSpeedRL', { type: 'sine', frequencyHz: 0.08 }, 0, 260, 32, 13, 'intel', 0.0625, 0),
        sig('WheelSpeedRR', { type: 'sine', frequencyHz: 0.08 }, 0, 260, 48, 13, 'intel', 0.0625, 0),
      ]),

      // Body — steering + brake
      // SteeringAngle: 16-bit signed, factor 0.1, -780–780 deg
      // BrakePressure: 10-bit, factor 0.1, 0–102.3 bar
      msg(0x2B0, 8, 20, [
        sig('SteeringAngle', { type: 'sine', frequencyHz: 0.5 }, -780, 780, 0, 16, 'intel', 0.1, 0, true),
        sig('BrakePressure', { type: 'step', stepValues: [0, 15, 50, 80, 100, 30, 0], intervalMs: 3000 }, 0, 102, 16, 10, 'intel', 0.1, 0),
      ]),

      // ThinkCity-inspired: BO_ 928 VCU_OffBoardData_0
      // SG_ DistanceTraveledSinceStart : 7|16@0+ (0.1,0) "km"
      // SG_ BatteryStateOfCharge : 23|16@0+ (0.1,0) "%"
      // SG_ OffboardVehicleSpeed : 39|16@0+ (0.1,0) "km/h"
      msg(0x3A0, 8, 1000, [
        sig('TripDistance', { type: 'ramp', periodMs: 600000 }, 0, 200, 7, 16, 'motorola', 0.1, 0),
        sig('FuelLevel', { type: 'ramp', periodMs: 600000 }, 80, 20, 23, 16, 'motorola', 0.1, 0),
        sig('AmbientTemp', { type: 'sine', frequencyHz: 0.001 }, -10, 40, 39, 16, 'motorola', 0.1, 0),
      ]),

      // ThinkCity-inspired: BO_ 836 TPMS_Wheel_Pressure
      // SG_ SensorPressure_LF/RF/RR/LR : 7/15/23/31|8@0+ (0.025,0) "bar"
      msg(0x344, 4, 5000, [
        sig('TirePressFL', { type: 'sine', frequencyHz: 0.001 }, 2.0, 2.5, 7, 8, 'motorola', 0.025, 0),
        sig('TirePressFR', { type: 'sine', frequencyHz: 0.001 }, 2.0, 2.5, 15, 8, 'motorola', 0.025, 0),
        sig('TirePressRL', { type: 'sine', frequencyHz: 0.001 }, 2.0, 2.5, 23, 8, 'motorola', 0.025, 0),
        sig('TirePressRR', { type: 'sine', frequencyHz: 0.001 }, 2.0, 2.5, 31, 8, 'motorola', 0.025, 0),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Scenario 4: Highway Cruise (mixed ECUs, steady-state with perturbations)
// ---------------------------------------------------------------------------

function buildHighwayCruise(): VirtualBusConfig {
  return {
    busId: 'gen-highway-cruise',
    name: 'Highway Cruise (120 km/h)',
    channelCount: 2,
    active: true,
    noise: { errorRate: 0, busOffProbability: 0, dropRate: 0 },
    messages: [
      // Engine at cruise: ~2800 RPM, ~85°C coolant, ~18% throttle
      msg(0x100, 8, 10, [
        sig('EngineRPM', { type: 'sine', frequencyHz: 0.05 }, 2600, 3000, 0, 16, 'intel', 0.25, 0),
        sig('CoolantTemp', { type: 'sine', frequencyHz: 0.002 }, 83, 88, 16, 8, 'intel', 1, -40),
        sig('ThrottlePos', { type: 'sine', frequencyHz: 0.1 }, 15, 22, 24, 8, 'intel', 0.392157, 0),
        sig('IntakeAirTemp', { type: 'sine', frequencyHz: 0.003 }, 25, 35, 32, 8, 'intel', 1, -40),
      ]),

      // Steady speed ~120 km/h with slight variation
      msg(0x200, 8, 20, [
        sig('VehicleSpeed', { type: 'sine', frequencyHz: 0.03 }, 118, 123, 0, 16, 'intel', 0.01, 0),
        sig('CruiseSetSpeed', { type: 'step', stepValues: [120], intervalMs: 60000 }, 120, 120, 16, 8, 'intel', 1, 0),
        sig('CruiseActive', { type: 'step', stepValues: [1], intervalMs: 60000 }, 1, 1, 24, 1, 'intel', 1, 0),
      ]),

      // Fuel system
      msg(0x300, 8, 500, [
        sig('FuelRate', { type: 'sine', frequencyHz: 0.02 }, 6.5, 8.5, 0, 16, 'intel', 0.05, 0),
        sig('FuelLevel', { type: 'ramp', periodMs: 1800000 }, 65, 55, 16, 8, 'intel', 0.392157, 0),
        sig('OilPressure', { type: 'sine', frequencyHz: 0.01 }, 2.5, 4.0, 24, 8, 'intel', 0.02, 0),
        sig('OilTemp', { type: 'ramp', periodMs: 300000 }, 90, 105, 32, 8, 'intel', 1, -40),
      ]),

      // Battery / alternator
      msg(0x400, 8, 2000, [
        sig('BatteryVoltage', { type: 'sine', frequencyHz: 0.01 }, 13.8, 14.4, 0, 16, 'intel', 0.001, 0),
        sig('AlternatorLoad', { type: 'sine', frequencyHz: 0.05 }, 30, 60, 16, 8, 'intel', 0.392157, 0),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Exported scenario registry
// ---------------------------------------------------------------------------

export const SIGNAL_SCENARIOS: SignalScenario[] = [
  {
    id: 'ev-powertrain',
    name: 'EV Powertrain',
    description: 'Nissan Leaf inverter, battery, wheel speeds, torque request',
    icon: '⚡',
    build: buildEVPowertrain,
  },
  {
    id: 'bms-monitoring',
    name: 'BMS Monitoring',
    description: 'EVTV BMS pack voltage, cell voltages, temperatures, inverter status',
    icon: '🔋',
    build: buildBMSMonitoring,
  },
  {
    id: 'ice-vehicle',
    name: 'ICE Vehicle',
    description: 'OBD-II engine RPM, coolant, throttle, wheel speeds, TPMS',
    icon: '🚗',
    build: buildICEVehicle,
  },
  {
    id: 'highway-cruise',
    name: 'Highway Cruise',
    description: 'Steady-state 120 km/h cruise with engine, fuel, battery',
    icon: '🛣️',
    build: buildHighwayCruise,
  },
];

/**
 * Get a scenario by ID.
 */
export function getScenario(id: string): SignalScenario | undefined {
  return SIGNAL_SCENARIOS.find((s) => s.id === id);
}
