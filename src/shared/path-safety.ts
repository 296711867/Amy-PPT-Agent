import path from 'node:path'

/**
 * Normalize a filesystem path for containment comparisons.
 * Lowercases on Windows so drive letters and directory casing never cause false rejections.
 */
export const normalizePathForCompare = (value: string): string => {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Returns true if `targetPath` is equal to or strictly inside `rootDir`.
 */
export const isPathInsideDir = (targetPath: string, rootDir: string): boolean => {
  const target = normalizePathForCompare(targetPath)
  const root = normalizePathForCompare(rootDir)
  if (target === root) return true
  const relative = path.relative(root, target)
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative)
}
