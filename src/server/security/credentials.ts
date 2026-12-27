import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getUserDataRoot } from '../env'
import log from '../logger'

const ENCRYPTED_V1_PREFIX = 'enc:v1:'
const ENCRYPTED_V2_PREFIX = 'enc:v2:'
const KEY_FILE_NAME = '.amy-ppt-master.key'
const IV_BYTES = 12
const KEY_BYTES = 32

let cachedMasterKey: Buffer | null = null

const getKeyFilePath = (): string => path.join(getUserDataRoot(), KEY_FILE_NAME)

const loadOrCreateMasterKey = (): Buffer => {
  if (cachedMasterKey) return cachedMasterKey

  const envHex = process.env.AMY_PPT_MASTER_KEY?.trim()
  if (envHex) {
    const keyBuf = Buffer.from(envHex, 'hex')
    if (keyBuf.byteLength !== KEY_BYTES) {
      throw new Error('AMY_PPT_MASTER_KEY must be a 64-character hex string (32 bytes)')
    }
    cachedMasterKey = keyBuf
    return cachedMasterKey
  }

  const keyPath = getKeyFilePath()
  fs.mkdirSync(path.dirname(keyPath), { recursive: true })

  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath, 'utf-8').trim()
    const parsed = Buffer.from(raw, 'hex')
    if (parsed.byteLength !== KEY_BYTES) {
      throw new Error(`Invalid master key length in ${keyPath}`)
    }
    cachedMasterKey = parsed
    return cachedMasterKey
  }

  const generated = crypto.randomBytes(KEY_BYTES)
  fs.writeFileSync(keyPath, generated.toString('hex'), { encoding: 'utf-8', mode: 0o600 })
  try {
    fs.chmodSync(keyPath, 0o600)
  } catch {
    // Windows chmod is best-effort.
  }
  cachedMasterKey = generated
  log.info('[security:credentials] created local AES-256-GCM master key', { keyPath })
  return cachedMasterKey
}

export const isLegacyElectronSecret = (raw?: string | null): boolean =>
  typeof raw === 'string' && raw.startsWith(ENCRYPTED_V1_PREFIX)

export const isEncryptedSecret = (raw?: string | null): boolean =>
  typeof raw === 'string' &&
  (raw.startsWith(ENCRYPTED_V2_PREFIX) || raw.startsWith(ENCRYPTED_V1_PREFIX))

/** Encrypt sensitive secrets with AES-256-GCM (`enc:v2:`). Never silently falls back to plaintext. */
export const encryptSecret = (plainText: string): string => {
  const normalized = plainText.trim()
  if (!normalized) return ''
  if (normalized.startsWith(ENCRYPTED_V2_PREFIX)) return normalized

  const key = loadOrCreateMasterKey()
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${ENCRYPTED_V2_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

/** Decrypt `enc:v2:` secrets. Legacy Electron `enc:v1:` secrets cannot be decrypted without Electron safeStorage and return empty string while leaving DB ciphertext intact. */
export const decryptSecret = (raw?: string | null): string => {
  if (!raw) return ''
  if (raw.startsWith(ENCRYPTED_V2_PREFIX)) {
    const payload = raw.slice(ENCRYPTED_V2_PREFIX.length)
    const parts = payload.split(':')
    if (parts.length !== 3) {
      log.warn('[security:credentials] malformed enc:v2 secret format')
      return ''
    }
    try {
      const key = loadOrCreateMasterKey()
      const iv = Buffer.from(parts[0], 'hex')
      const authTag = Buffer.from(parts[1], 'hex')
      const ciphertext = Buffer.from(parts[2], 'hex')
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(authTag)
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
      return decrypted.toString('utf8').trim()
    } catch (error) {
      log.warn('[security:credentials] failed to decrypt enc:v2 secret', {
        message: error instanceof Error ? error.message : String(error)
      })
      return ''
    }
  }
  if (raw.startsWith(ENCRYPTED_V1_PREFIX)) {
    log.warn(
      '[security:credentials] encountered legacy Electron enc:v1 secret; please re-enter this API key in Settings to migrate to Web AES-256-GCM encryption'
    )
    return ''
  }
  return raw.trim()
}

export const resetMasterKeyCacheForTest = (): void => {
  cachedMasterKey = null
}
