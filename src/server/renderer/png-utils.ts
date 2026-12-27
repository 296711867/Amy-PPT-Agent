import { PNG } from 'pngjs'

export interface DecodedRgbaImage {
  width: number
  height: number
  data: Buffer
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * O(1) PNG dimension lookup from the 24-byte IHDR header without inflating pixel data.
 */
export function readPngDimensions(pngBuffer: Buffer): { width: number; height: number } | null {
  if (pngBuffer.byteLength < 24) return null
  if (!pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null
  if (pngBuffer.toString('ascii', 12, 16) !== 'IHDR') return null
  const width = pngBuffer.readUInt32BE(16)
  const height = pngBuffer.readUInt32BE(20)
  if (width <= 0 || height <= 0) return null
  return { width, height }
}

export function decodePngToRgba(pngBuffer: Buffer): DecodedRgbaImage {
  const parsed = PNG.sync.read(pngBuffer)
  return {
    width: parsed.width,
    height: parsed.height,
    data: parsed.data
  }
}

/**
 * Downsample or resize a PNG buffer to exact target dimensions using bilinear sampling.
 * Returns the original buffer untouched if dimensions already match (checked in O(1) via IHDR).
 */
export function resizePngBuffer(
  pngBuffer: Buffer,
  targetWidth: number,
  targetHeight: number
): Buffer {
  const w = Math.max(1, Math.round(targetWidth))
  const h = Math.max(1, Math.round(targetHeight))
  const headerDims = readPngDimensions(pngBuffer)
  if (headerDims && headerDims.width === w && headerDims.height === h) {
    return pngBuffer
  }

  const src = PNG.sync.read(pngBuffer)
  if (src.width === w && src.height === h) {
    return pngBuffer
  }

  const dst = new PNG({ width: w, height: h })
  const srcW = src.width
  const srcH = src.height
  const srcData = src.data
  const dstData = dst.data
  const scaleX = srcW / w
  const scaleY = srcH / h

  // Precompute horizontal sampling indices and weights once (saves O(w * h) floor/clamp work)
  const x0Arr = new Int32Array(w)
  const x1Arr = new Int32Array(w)
  const fxArr = new Float32Array(w)
  const invFxArr = new Float32Array(w)
  for (let x = 0; x < w; x += 1) {
    const sx = Math.min(srcW - 1, (x + 0.5) * scaleX - 0.5)
    const x0 = sx < 0 ? 0 : Math.floor(sx)
    const x1 = x0 + 1 < srcW ? x0 + 1 : srcW - 1
    const fx = sx > x0 ? sx - x0 : 0
    x0Arr[x] = x0 * 4
    x1Arr[x] = x1 * 4
    fxArr[x] = fx
    invFxArr[x] = 1 - fx
  }

  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(srcH - 1, (y + 0.5) * scaleY - 0.5)
    const y0 = sy < 0 ? 0 : Math.floor(sy)
    const y1 = y0 + 1 < srcH ? y0 + 1 : srcH - 1
    const fy = sy > y0 ? sy - y0 : 0
    const invFy = 1 - fy
    const row0 = y0 * srcW * 4
    const row1 = y1 * srcW * 4
    const outRow = y * w * 4

    for (let x = 0; x < w; x += 1) {
      const i00 = row0 + x0Arr[x]
      const i10 = row0 + x1Arr[x]
      const i01 = row1 + x0Arr[x]
      const i11 = row1 + x1Arr[x]
      const fx = fxArr[x]
      const invFx = invFxArr[x]
      const outIdx = outRow + x * 4

      const w00 = invFx * invFy
      const w10 = fx * invFy
      const w01 = invFx * fy
      const w11 = fx * fy

      dstData[outIdx] =
        (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11 + 0.5) |
        0
      dstData[outIdx + 1] =
        (srcData[i00 + 1] * w00 +
          srcData[i10 + 1] * w10 +
          srcData[i01 + 1] * w01 +
          srcData[i11 + 1] * w11 +
          0.5) |
        0
      dstData[outIdx + 2] =
        (srcData[i00 + 2] * w00 +
          srcData[i10 + 2] * w10 +
          srcData[i01 + 2] * w01 +
          srcData[i11 + 2] * w11 +
          0.5) |
        0
      dstData[outIdx + 3] =
        (srcData[i00 + 3] * w00 +
          srcData[i10 + 3] * w10 +
          srcData[i01 + 3] * w01 +
          srcData[i11 + 3] * w11 +
          0.5) |
        0
    }
  }

  return PNG.sync.write(dst)
}
