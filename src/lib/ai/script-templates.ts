/**
 * Script Templates — Component 17 (AI Copilot)
 *
 * Built-in script templates for common automotive automation tasks.
 * Templates use `{{paramName}}` placeholders filled by `generateScript()`.
 *
 * Requirements: 24.2
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A reusable script template with named parameters. */
export interface ScriptTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly template: string;
  readonly parameters: string[];
}

// ---------------------------------------------------------------------------
// Built-in Templates
// ---------------------------------------------------------------------------

const TEMPLATES: readonly ScriptTemplate[] = [
  {
    id: 'cyclic-transmission',
    name: 'Cyclic CAN Transmission',
    description: 'Send a CAN frame at a configurable interval.',
    template: [
      '// Cyclic CAN Transmission',
      '// Sends CAN ID {{canId}} every {{intervalMs}} ms',
      'const canId = {{canId}};',
      'const intervalMs = {{intervalMs}};',
      'const data = [{{dataBytes}}];',
      '',
      'function sendFrame() {',
      '  bus.send({ id: canId, data: new Uint8Array(data) });',
      '}',
      '',
      'const timer = setInterval(sendFrame, intervalMs);',
      '',
      '// Call clearInterval(timer) to stop',
    ].join('\n'),
    parameters: ['canId', 'intervalMs', 'dataBytes'],
  },
  {
    id: 'dtc-polling',
    name: 'DTC Polling via UDS',
    description: 'Periodically read Diagnostic Trouble Codes via UDS.',
    template: [
      '// DTC Polling via UDS',
      '// Polls DTCs every {{intervalMs}} ms',
      'const requestId = {{requestId}};',
      'const responseId = {{responseId}};',
      'const intervalMs = {{intervalMs}};',
      '',
      'async function pollDTCs() {',
      '  const response = await uds.readDTCInformation(0x01);',
      '  console.log("DTCs:", response);',
      '}',
      '',
      'const timer = setInterval(pollDTCs, intervalMs);',
      '',
      '// Call clearInterval(timer) to stop',
    ].join('\n'),
    parameters: ['requestId', 'responseId', 'intervalMs'],
  },
  {
    id: 'parameter-sweep',
    name: 'XCP Parameter Sweep',
    description: 'Sweep an XCP parameter through a range of values.',
    template: [
      '// XCP Parameter Sweep',
      '// Sweeps parameter at address {{address}} from {{startValue}} to {{endValue}} in steps of {{stepSize}}',
      'const address = {{address}};',
      'const startValue = {{startValue}};',
      'const endValue = {{endValue}};',
      'const stepSize = {{stepSize}};',
      'const delayMs = {{delayMs}};',
      '',
      'async function sweep() {',
      '  for (let value = startValue; value <= endValue; value += stepSize) {',
      '    const buf = new Uint8Array(4);',
      '    new DataView(buf.buffer).setFloat32(0, value, true);',
      '    await xcp.download(address, buf);',
      '    await new Promise(r => setTimeout(r, delayMs));',
      '  }',
      '  console.log("Sweep complete");',
      '}',
      '',
      'sweep();',
    ].join('\n'),
    parameters: ['address', 'startValue', 'endValue', 'stepSize', 'delayMs'],
  },
  {
    id: 'data-triggered-recording',
    name: 'Data-Triggered Recording',
    description: 'Start recording when a signal exceeds a threshold.',
    template: [
      '// Data-Triggered Recording',
      '// Records when signal "{{signalName}}" exceeds {{threshold}}',
      'const signalName = "{{signalName}}";',
      'const threshold = {{threshold}};',
      'let recording = false;',
      '',
      'function onSignalUpdate(name, value) {',
      '  if (name === signalName && value > threshold && !recording) {',
      '    recording = true;',
      '    recorder.start();',
      '    console.log("Recording started: " + name + " = " + value);',
      '  }',
      '}',
      '',
      'signals.onUpdate(onSignalUpdate);',
    ].join('\n'),
    parameters: ['signalName', 'threshold'],
  },
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Return all available script templates. */
export function getTemplates(): readonly ScriptTemplate[] {
  return TEMPLATES;
}

/**
 * Fill a template's `{{param}}` placeholders with the given values
 * and return the resulting JavaScript code.
 *
 * @throws Error if `templateId` is unknown.
 */
export function generateScript(
  templateId: string,
  params: Record<string, string>,
): string {
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) {
    throw new Error(`Unknown script template: "${templateId}"`);
  }

  let code = tpl.template;
  for (const [key, value] of Object.entries(params)) {
    code = code.replaceAll(`{{${key}}}`, value);
  }
  return code;
}
