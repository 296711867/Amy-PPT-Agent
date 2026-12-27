export function localAssetUrl(filePath: string): string {
  return `/api/local-asset?path=${encodeURIComponent(filePath)}`
}
