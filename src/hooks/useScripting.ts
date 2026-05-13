/**
 * useScripting Hook
 *
 * React hook wrapping the scripting Zustand store and ScriptEngine.
 * Provides executeScript(), stopScript(), and clearConsole() actions.
 *
 * Requirements: 18.1, 18.2, 18.5
 */

import { useCallback, useEffect, useRef } from 'react';
import { useScriptingStore } from '@/stores/scripting';
import { ScriptEngine } from '@/lib/scripting/engine';
import type { ScriptState, ScriptConsoleEntry } from '@/lib/scripting/types';

export interface UseScriptingReturn {
  scriptCode: string;
  state: ScriptState;
  consoleOutput: ScriptConsoleEntry[];

  setCode: (code: string) => void;
  executeScript: () => void;
  stopScript: () => void;
  clearConsole: () => void;
}

export function useScripting(): UseScriptingReturn {
  const engineRef = useRef<ScriptEngine | null>(null);

  const scriptCode = useScriptingStore((s) => s.scriptCode);
  const state = useScriptingStore((s) => s.state);
  const consoleOutput = useScriptingStore((s) => s.consoleOutput);

  // Initialize engine and wire up callbacks
  useEffect(() => {
    const engine = new ScriptEngine();
    engineRef.current = engine;

    engine.onOutput((entry) => {
      useScriptingStore.getState().addConsoleEntry(entry);
    });

    engine.onError((message, lineNumber) => {
      useScriptingStore.getState().setState('error');
      useScriptingStore.getState().addConsoleEntry({
        timestamp: Date.now(),
        level: 'error',
        message,
        lineNumber,
      });
    });

    engine.onCompleted(() => {
      const current = useScriptingStore.getState().state;
      if (current === 'running') {
        useScriptingStore.getState().setState('idle');
      }
    });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const setCode = useCallback((code: string) => {
    useScriptingStore.getState().setCode(code);
  }, []);

  const executeScript = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const code = useScriptingStore.getState().scriptCode;
    useScriptingStore.getState().setState('running');
    engine.execute(code);
  }, []);

  const stopScript = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    useScriptingStore.getState().setState('stopped');
    engine.stop();
  }, []);

  const clearConsole = useCallback(() => {
    useScriptingStore.getState().clearConsole();
  }, []);

  return {
    scriptCode,
    state,
    consoleOutput,
    setCode,
    executeScript,
    stopScript,
    clearConsole,
  };
}
