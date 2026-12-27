import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  isLegacyElectronSecret
} from '@server/security/credentials'

export type RuntimeCredentials = {
  encryptApiKey(apiKey: string): string
  decryptApiKey(rawValue: unknown): string
  encryptSecret(plainText: string): string
  decryptSecret(raw?: string | null): string
  isEncryptedSecret(raw?: string | null): boolean
  isLegacyElectronSecret(raw?: string | null): boolean
}

export function createRuntimeCredentials(): RuntimeCredentials {
  return {
    encryptApiKey: (apiKey: string) => encryptSecret(apiKey),
    decryptApiKey: (rawValue: unknown) =>
      typeof rawValue === 'string' ? decryptSecret(rawValue) : '',
    encryptSecret,
    decryptSecret,
    isEncryptedSecret,
    isLegacyElectronSecret
  }
}

export { decryptSecret, encryptSecret, isEncryptedSecret, isLegacyElectronSecret }
