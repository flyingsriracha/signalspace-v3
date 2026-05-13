/**
 * WebGL Shaders for signal trace line rendering.
 *
 * Vertex shader transforms data coordinates (timestamp, value) to clip space
 * using viewport uniforms. Fragment shader outputs a solid color per trace.
 *
 * Following TimeChart's pattern of using uniforms for viewport transform
 * rather than recomputing vertex positions on the CPU each frame.
 */

/**
 * Vertex shader — transforms (timestamp, value) pairs to clip space.
 *
 * Uniforms:
 *   u_xMin, u_xMax — viewport time range
 *   u_yMin, u_yMax — viewport value range
 *
 * Attributes:
 *   a_position — vec2(timestamp, value)
 */
export const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;

  uniform float u_xMin;
  uniform float u_xMax;
  uniform float u_yMin;
  uniform float u_yMax;

  void main() {
    float x = 2.0 * (a_position.x - u_xMin) / (u_xMax - u_xMin) - 1.0;
    float y = 2.0 * (a_position.y - u_yMin) / (u_yMax - u_yMin) - 1.0;
    gl_Position = vec4(x, y, 0.0, 1.0);
  }
`;

/**
 * Fragment shader — solid color output per signal trace.
 *
 * Uniforms:
 *   u_color — vec4 RGBA color
 */
export const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;
  uniform vec4 u_color;
  void main() {
    gl_FragColor = u_color;
  }
`;

/**
 * Compile a WebGL shader from source.
 * @throws Error if compilation fails.
 */
export function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create shader');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'Unknown error';
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed: ${info}`);
  }
  return shader;
}

/**
 * Create and link a WebGL program from vertex + fragment shaders.
 * @throws Error if linking fails.
 */
export function createProgram(
  gl: WebGLRenderingContext,
  vertexShader: WebGLShader,
  fragmentShader: WebGLShader,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) {
    throw new Error('Failed to create program');
  }
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? 'Unknown error';
    gl.deleteProgram(program);
    throw new Error(`Program linking failed: ${info}`);
  }
  return program;
}

/**
 * Parse a CSS hex color (#RRGGBB or #RRGGBBAA) to [r, g, b, a] in [0, 1].
 */
export function parseColor(hex: string): [number, number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const a = clean.length >= 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1;
  return [r, g, b, a];
}
