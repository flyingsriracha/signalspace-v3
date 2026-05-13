/**
 * XCP Store — Unit Tests
 *
 * Tests for task 34.5:
 * - A2L loading populates measurements and characteristics
 * - Connect/disconnect lifecycle
 * - DAQ configure/start/stop
 * - Parameter read/write
 * - Error formatting with XCP error codes
 * - Disconnect cleans up DAQ resources
 * - Reset clears all state
 *
 * Requirements: 11.1, 11.5, 11.6
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useXCPStore, formatXCPError } from './xcp';
import { XCPError } from '@/lib/xcp/types';
import type { XCPSession } from '@/lib/xcp/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SAMPLE_A2L = `
ASAP2_VERSION 1 71
/begin PROJECT TestProject ""
  /begin MODULE TestModule ""
    /begin MEASUREMENT EngineSpeed "Engine speed" UWORD SpeedConv 1 0 0 8000
      ECU_ADDRESS 0x1000
    /end MEASUREMENT
    /begin MEASUREMENT CoolantTemp "Coolant temp" SWORD TempConv 1 0 -40 150
      ECU_ADDRESS 0x1004
    /end MEASUREMENT
    /begin CHARACTERISTIC InjTime "Injection time" VALUE 0x2000 RecLayout 0.1 TimeConv 0 50
    /end CHARACTERISTIC
  /end MODULE
/end PROJECT
`;

function makeMockSession(state: XCPSession['state'] = 'connected'): XCPSession {
  return {
    state,
    transportLayer: 'can',
    maxCto: 8,
    maxDto: 8,
    byteOrder: 'little-endian',
    resources: { calPag: true, daq: true, stim: false, pgm: false },
  };
}

function makeMockModule(sessionState: XCPSession['state'] = 'connected') {
  const session = makeMockSession(sessionState);
  return {
    connect: vi.fn().mockResolvedValue(session),
    disconnect: vi.fn().mockResolvedValue(undefined),
    getSession: vi.fn().mockReturnValue(session),
    configureDaq: vi.fn().mockResolvedValue(undefined),
    startDaq: vi.fn().mockResolvedValue(undefined),
    stopDaq: vi.fn().mockResolvedValue(undefined),
    shortUpload: vi.fn().mockResolvedValue(new Uint8Array([0x42, 0x00])),
    shortDownload: vi.fn().mockResolvedValue(undefined),
    onDaqData: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('XCP Store — A2L loading', () => {
  beforeEach(() => {
    useXCPStore.getState().reset();
  });

  it('loads A2L file and populates measurements and characteristics', () => {
    useXCPStore.getState().loadA2L(SAMPLE_A2L);
    const state = useXCPStore.getState();

    expect(state.a2lFile).not.toBeNull();
    expect(state.measurements).toHaveLength(2);
    expect(state.characteristics).toHaveLength(1);
    expect(state.error).toBeNull();
  });

  it('extracts measurement names correctly', () => {
    useXCPStore.getState().loadA2L(SAMPLE_A2L);
    const names = useXCPStore.getState().measurements.map((m) => m.name);
    expect(names).toContain('EngineSpeed');
    expect(names).toContain('CoolantTemp');
  });

  it('extracts characteristic names correctly', () => {
    useXCPStore.getState().loadA2L(SAMPLE_A2L);
    const names = useXCPStore.getState().characteristics.map((c) => c.name);
    expect(names).toContain('InjTime');
  });

  it('extracts measurement addresses', () => {
    useXCPStore.getState().loadA2L(SAMPLE_A2L);
    const engineSpeed = useXCPStore.getState().measurements.find((m) => m.name === 'EngineSpeed');
    expect(engineSpeed?.address).toBe(0x1000);
  });

  it('sets error on invalid A2L content', () => {
    useXCPStore.getState().loadA2L('this is not valid A2L');
    const state = useXCPStore.getState();
    expect(state.measurements).toHaveLength(0);
  });
});

describe('XCP Store — connect/disconnect', () => {
  beforeEach(() => {
    useXCPStore.getState().reset();
  });

  it('connects and sets session', async () => {
    const module = makeMockModule();
    const transport = { send: vi.fn(), receive: vi.fn(), open: vi.fn(), close: vi.fn() };
    const config = { type: 'can' as const, requestId: 0x600, responseId: 0x601 };

    await useXCPStore.getState().connect(config, transport, module as never);

    const state = useXCPStore.getState();
    expect(state.session).not.toBeNull();
    expect(state.session?.state).toBe('connected');
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(module.connect).toHaveBeenCalledWith(config, transport);
  });

  it('sets error on connect failure', async () => {
    const module = makeMockModule();
    module.connect.mockRejectedValue(new XCPError(0x24));
    const transport = { send: vi.fn(), receive: vi.fn(), open: vi.fn(), close: vi.fn() };
    const config = { type: 'can' as const, requestId: 0x600, responseId: 0x601 };

    await useXCPStore.getState().connect(config, transport, module as never);

    const state = useXCPStore.getState();
    expect(state.session).toBeNull();
    expect(state.error).toContain('0x24');
    expect(state.error).toContain('ERR_ACCESS_DENIED');
  });

  it('disconnects and clears session and DAQ state', async () => {
    const module = makeMockModule();
    const transport = { send: vi.fn(), receive: vi.fn(), open: vi.fn(), close: vi.fn() };
    const config = { type: 'can' as const, requestId: 0x600, responseId: 0x601 };

    await useXCPStore.getState().connect(config, transport, module as never);
    expect(useXCPStore.getState().session).not.toBeNull();

    await useXCPStore.getState().disconnect(module as never);

    const state = useXCPStore.getState();
    expect(state.session).toBeNull();
    expect(state.daqLists).toHaveLength(0);
    expect(state.measuredValues.size).toBe(0);
    expect(state.loading).toBe(false);
    expect(module.disconnect).toHaveBeenCalled();
  });

  it('stops DAQ before disconnect when DAQ is running', async () => {
    const module = makeMockModule('daq_running');
    useXCPStore.setState({ session: makeMockSession('daq_running') });

    await useXCPStore.getState().disconnect(module as never);

    expect(module.stopDaq).toHaveBeenCalled();
    expect(module.disconnect).toHaveBeenCalled();
  });
});

describe('XCP Store — DAQ lifecycle', () => {
  beforeEach(() => {
    useXCPStore.getState().reset();
    useXCPStore.setState({ session: makeMockSession() });
  });

  it('configureDaq stores lists and updates session', async () => {
    const module = makeMockModule('daq_configured');
    module.getSession.mockReturnValue(makeMockSession('daq_configured'));
    const lists = [{ eventChannel: 1, entries: [{ address: 0x1000, addressExt: 0, size: 2 }] }];

    await useXCPStore.getState().configureDaq(lists, module as never);

    const state = useXCPStore.getState();
    expect(state.daqLists).toEqual(lists);
    expect(state.session?.state).toBe('daq_configured');
    expect(module.configureDaq).toHaveBeenCalledWith(lists);
  });

  it('startDaq updates session state', async () => {
    const module = makeMockModule('daq_running');
    module.getSession.mockReturnValue(makeMockSession('daq_running'));

    await useXCPStore.getState().startDaq(module as never);

    expect(useXCPStore.getState().session?.state).toBe('daq_running');
    expect(module.startDaq).toHaveBeenCalled();
  });

  it('stopDaq clears DAQ lists and measured values', async () => {
    const module = makeMockModule('connected');
    module.getSession.mockReturnValue(makeMockSession('connected'));
    useXCPStore.setState({
      daqLists: [{ eventChannel: 1, entries: [] }],
      measuredValues: new Map([['test', { name: 'test', address: 0, rawValue: new Uint8Array([1]), timestamp: 0 }]]),
    });

    await useXCPStore.getState().stopDaq(module as never);

    const state = useXCPStore.getState();
    expect(state.daqLists).toHaveLength(0);
    expect(state.measuredValues.size).toBe(0);
    expect(module.stopDaq).toHaveBeenCalled();
  });
});

describe('XCP Store — parameter read/write', () => {
  beforeEach(() => {
    useXCPStore.getState().reset();
    useXCPStore.setState({ session: makeMockSession() });
  });

  it('readParameter returns data from shortUpload', async () => {
    const module = makeMockModule();
    const result = await useXCPStore.getState().readParameter(0x1000, 2, module as never);

    expect(result).toEqual(new Uint8Array([0x42, 0x00]));
    expect(module.shortUpload).toHaveBeenCalledWith(0x1000, 2);
  });

  it('readParameter sets error on failure', async () => {
    const module = makeMockModule();
    module.shortUpload.mockRejectedValue(new XCPError(0x22));

    const result = await useXCPStore.getState().readParameter(0x1000, 2, module as never);

    expect(result).toBeNull();
    expect(useXCPStore.getState().error).toContain('ERR_OUT_OF_RANGE');
  });

  it('writeParameter calls shortDownload', async () => {
    const module = makeMockModule();
    const data = new Uint8Array([0xff, 0x00]);

    const success = await useXCPStore.getState().writeParameter(0x2000, data, module as never);

    expect(success).toBe(true);
    expect(module.shortDownload).toHaveBeenCalledWith(0x2000, data);
  });

  it('writeParameter sets error on failure', async () => {
    const module = makeMockModule();
    module.shortDownload.mockRejectedValue(new XCPError(0x23));

    const success = await useXCPStore.getState().writeParameter(0x2000, new Uint8Array([1]), module as never);

    expect(success).toBe(false);
    expect(useXCPStore.getState().error).toContain('ERR_WRITE_PROTECTED');
  });
});

describe('XCP Store — measured values', () => {
  beforeEach(() => {
    useXCPStore.getState().reset();
  });

  it('updateMeasuredValues adds new entries', () => {
    useXCPStore.getState().updateMeasuredValues([
      { name: 'EngineSpeed', address: 0x1000, rawValue: new Uint8Array([0x10, 0x27]), timestamp: 100 },
    ]);

    const values = useXCPStore.getState().measuredValues;
    expect(values.size).toBe(1);
    expect(values.get('EngineSpeed')?.address).toBe(0x1000);
  });

  it('updateMeasuredValues overwrites existing entries', () => {
    useXCPStore.getState().updateMeasuredValues([
      { name: 'EngineSpeed', address: 0x1000, rawValue: new Uint8Array([0x10]), timestamp: 100 },
    ]);
    useXCPStore.getState().updateMeasuredValues([
      { name: 'EngineSpeed', address: 0x1000, rawValue: new Uint8Array([0x20]), timestamp: 200 },
    ]);

    const values = useXCPStore.getState().measuredValues;
    expect(values.size).toBe(1);
    expect(values.get('EngineSpeed')?.timestamp).toBe(200);
  });
});

describe('XCP Store — error formatting', () => {
  it('formats XCPError with code name', () => {
    const err = new XCPError(0x24);
    const msg = formatXCPError(err);
    expect(msg).toContain('0x24');
    expect(msg).toContain('ERR_ACCESS_DENIED');
  });

  it('formats XCPError with unknown code', () => {
    const err = new XCPError(0x99);
    const msg = formatXCPError(err);
    expect(msg).toContain('0x99');
    expect(msg).toContain('UNKNOWN');
  });

  it('formats regular Error', () => {
    const err = new Error('Connection timeout');
    expect(formatXCPError(err)).toBe('Connection timeout');
  });

  it('formats unknown error type', () => {
    expect(formatXCPError('something')).toBe('Unknown error');
  });
});

describe('XCP Store — reset', () => {
  it('clears all state', () => {
    useXCPStore.getState().loadA2L(SAMPLE_A2L);
    useXCPStore.setState({
      session: makeMockSession(),
      daqLists: [{ eventChannel: 1, entries: [] }],
      error: 'some error',
    });

    useXCPStore.getState().reset();

    const state = useXCPStore.getState();
    expect(state.session).toBeNull();
    expect(state.a2lFile).toBeNull();
    expect(state.measurements).toHaveLength(0);
    expect(state.characteristics).toHaveLength(0);
    expect(state.daqLists).toHaveLength(0);
    expect(state.measuredValues.size).toBe(0);
    expect(state.error).toBeNull();
    expect(state.loading).toBe(false);
  });
});
