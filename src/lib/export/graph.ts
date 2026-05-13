/**
 * Graph Export — Component 19 (Report Generation & Data Export)
 *
 * Export visualization graphs as PNG or SVG image files using native
 * browser APIs (canvas.toBlob, XMLSerializer, Blob, URL.createObjectURL).
 *
 * Requirements: 19.1
 */

/**
 * Trigger a browser download from a Blob.
 */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Export an HTMLCanvasElement as a PNG file download.
 */
export function exportToPNG(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to create PNG blob from canvas'));
        return;
      }
      const name = filename.endsWith('.png') ? filename : `${filename}.png`;
      downloadBlob(blob, name);
      resolve();
    }, 'image/png');
  });
}

/**
 * Export an SVGElement as an SVG file download.
 */
export function exportToSVG(svgElement: SVGElement, filename: string): void {
  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgElement);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const name = filename.endsWith('.svg') ? filename : `${filename}.svg`;
  downloadBlob(blob, name);
}

/**
 * Capture a visualization container as a PNG or SVG Blob.
 *
 * For PNG: looks for a <canvas> element inside the container and converts it.
 * For SVG: looks for an <svg> element inside the container and serializes it.
 */
export async function captureVisualization(
  container: HTMLElement,
  format: 'png' | 'svg',
): Promise<Blob> {
  if (format === 'png') {
    const canvas = container.querySelector('canvas');
    if (!canvas) {
      throw new Error('No <canvas> element found in container for PNG capture');
    }
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Failed to create PNG blob from canvas'));
          return;
        }
        resolve(blob);
      }, 'image/png');
    });
  }

  // SVG format
  const svg = container.querySelector('svg');
  if (!svg) {
    throw new Error('No <svg> element found in container for SVG capture');
  }
  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svg);
  return new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
}
