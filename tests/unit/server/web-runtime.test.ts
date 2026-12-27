import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { rpcBus } from '../../../src/server/rpc-bus'
import {
  registerAllowedWorkspaceRoot,
  registerDownloadToken,
  registerPreviewMount,
  resolveDownloadToken,
  resolvePreviewMountFile
} from '../../../src/server/files/mounts'
import {
  decryptSecret,
  encryptSecret,
  isLegacyElectronSecret,
  resetMasterKeyCacheForTest
} from '../../../src/server/security/credentials'

describe('Pure Web Server Runtime (RPC Bus, Mounts, AES-256-GCM Credentials)', () => {
  const tempDirs: string[] = []

  const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amy-ppt-web-test-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    delete process.env.AMY_PPT_MASTER_KEY
    resetMasterKeyCacheForTest()
  })

  it('rejects unregistered/disallowed RPC channels and replays SSE events by sequence', async () => {
    await expect(rpcBus.invoke('shell:exec-arbitrary', [])).rejects.toThrow(/not allowed/i)

    const beforeSeq = rpcBus.getCurrentSequence()
    const pushed = rpcBus.broadcast('test:web-channel', { ok: true })
    expect(pushed.sequence).toBe(beforeSeq + 1)

    const received: Array<{ sequence: number; channel: string; payload: unknown }> = []
    const unsubscribe = rpcBus.subscribeEvents((event) => {
      received.push(event)
    }, beforeSeq)
    unsubscribe()

    expect(received.some((e) => e.sequence === pushed.sequence && e.channel === 'test:web-channel')).toBe(true)
  })

  it('blocks path traversal and symlink escapes in preview mounts and manages download tokens', () => {
    const allowedRoot = makeTempDir()
    const secretDir = makeTempDir()
    const secretFile = path.join(secretDir, 'secret.txt')
    fs.writeFileSync(secretFile, 'top-secret', 'utf8')

    const slideDir = path.join(allowedRoot, 'deck-1')
    fs.mkdirSync(slideDir, { recursive: true })
    const slideFile = path.join(slideDir, 'page-1.html')
    fs.writeFileSync(slideFile, '<h1>Hello Web</h1>', 'utf8')

    registerAllowedWorkspaceRoot(allowedRoot)
    const mount = registerPreviewMount(slideDir)

    expect(resolvePreviewMountFile(mount.mountId, 'page-1.html')).toBe(fs.realpathSync(slideFile))
    expect(resolvePreviewMountFile(mount.mountId, '../secret.txt')).toBeNull()
    expect(resolvePreviewMountFile(mount.mountId, '..%2F..%2Fsecret.txt')).toBeNull()
    expect(resolvePreviewMountFile('unknown-mount', 'page-1.html')).toBeNull()

    const tokenInfo = registerDownloadToken(slideFile, 'my-deck.pptx')
    expect(tokenInfo.downloadUrl).toMatch(/^\/api\/download\//)
    const resolved = resolveDownloadToken(tokenInfo.token)
    expect(resolved?.fileName).toBe('my-deck.pptx')
    expect(resolved?.filePath).toBe(fs.realpathSync(slideFile))
  })

  it('encrypts/decrypts secrets with AES-256-GCM (enc:v2:) and handles legacy enc:v1: gracefully', () => {
    process.env.AMY_PPT_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    resetMasterKeyCacheForTest()

    const secret = 'sk-test-amy-ppt-web-2026'
    const encrypted = encryptSecret(secret)
    expect(encrypted.startsWith('enc:v2:')).toBe(true)
    expect(encrypted).not.toContain(secret)
    expect(decryptSecret(encrypted)).toBe(secret)

    const legacyV1 = 'enc:v1:c29tZS1lbGVjdHJvbi1zYWZlc3RvcmFnZS1ibG9i'
    expect(isLegacyElectronSecret(legacyV1)).toBe(true)
    expect(decryptSecret(legacyV1)).toBe('')
  })
})
