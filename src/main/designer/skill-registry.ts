/**
 * 模块 B · 设计师技能注册表
 *
 * 技能包目录约定
 *
 * designer-skills/<designer-id>/
 *   manifest.json
 *   dna.json
 *   policy.json
 *   SKILL.md
 *   families/<family-id>.json
 *   archetypes/<archetype-id>.json
 *   prompts/<prompt-file>.md
 *
 * 本次交付为只读工作区中的完整源码，尚未写入仓库。
 * 使用 TypeScript Compiler API 在内存中完成 strict + noEmit 检查。
 * 共享契约使用仓库真实源码，部分不可读依赖使用最小类型声明。
 * 尚未完成项目原生 tsc、Vitest、独立子代理审核及真实 PPTX 导出验收。
 */

import fs from 'node:fs'
import path from 'node:path'
import { getResourcesRoot } from '@server/env'
import {
  assertSafeId,
  validateDesignerManifest,
  validateDesignerDna,
  validateDesignerPolicy,
  validateUiFamilyPreset,
  validateLayoutArchetypeSpec
} from '@shared/designer/schema'
import type { DesignerManifest, DesignerSkillBundle } from '@shared/designer/types'

export type DesignerSkillSummary = Pick<
  DesignerManifest,
  | 'id'
  | 'displayName'
  | 'version'
  | 'domain'
  | 'summary'
  | 'families'
  | 'archetypes'
  | 'corpusStats'
>

type DesignerCatalog = Map<string, DesignerSkillBundle>

const MAX_SKILL_FILE_BYTES = 2 * 1024 * 1024
const catalogCache = new Map<string, DesignerCatalog>()

function resolveSkillRoot(baseDir?: string): string {
  return path.resolve(baseDir ?? path.join(getResourcesRoot(), 'designer-skills'))
}

function readSkillFile(rootDir: string, ...parts: string[]): string {
  let current = rootDir

  for (const part of parts) {
    if (
      !part ||
      part === '.' ||
      part === '..' ||
      part.includes('\0') ||
      part.includes('/') ||
      part.includes('\\') ||
      path.isAbsolute(part)
    ) {
      throw new Error(`Unsafe designer skill path segment: ${part}`)
    }

    current = path.join(current, part)

    const stat = fs.lstatSync(current)

    if (stat.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in designer skills: ${current}`)
    }

    if (stat.isFile() && stat.size > MAX_SKILL_FILE_BYTES) {
      throw new Error(`Designer skill file exceeds 2 MiB: ${current}`)
    }
  }

  const stat = fs.lstatSync(current)

  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`Expected a non-empty regular skill file: ${current}`)
  }

  return fs.readFileSync(current, 'utf8').replace(/^\uFEFF/, '')
}

function readSkillJson(rootDir: string, ...parts: string[]): unknown {
  const value = readSkillFile(rootDir, ...parts)

  try {
    return JSON.parse(value) as unknown
  } catch (error) {
    throw new Error(`Invalid designer JSON: ${path.join(rootDir, ...parts)}`, {
      cause: error
    })
  }
}

function indexManifestEntries<K extends string, T>(
  keys: readonly K[],
  loader: (id: K) => T,
  label: string
): Record<K, T> {
  if (new Set(keys).size !== keys.length) {
    throw new Error(`Duplicate designer manifest entry in ${label}`)
  }

  return Object.fromEntries(keys.map((id) => [id, loader(id)])) as Record<K, T>
}

function loadDesignerPackage(rootDir: string): DesignerSkillBundle {
  const rootStat = fs.lstatSync(rootDir)

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`Invalid designer package directory: ${rootDir}`)
  }

  const rawManifest = readSkillJson(rootDir, 'manifest.json')
  const manifest = validateDesignerManifest(rawManifest)

  // 共享 schema 会过滤非法 prompt 文件名。
  // 注册阶段要求声明内容完整有效，避免静默丢弃错误配置。
  const rawPromptFiles = (rawManifest as { promptFiles?: unknown }).promptFiles

  if (
    rawPromptFiles !== undefined &&
    (!Array.isArray(rawPromptFiles) ||
      rawPromptFiles.length !== manifest.promptFiles.length)
  ) {
    throw new Error(`Invalid promptFiles in designer ${manifest.id}`)
  }

  const dna = validateDesignerDna(readSkillJson(rootDir, 'dna.json'))
  const policy = validateDesignerPolicy(readSkillJson(rootDir, 'policy.json'))

  // schema 内部使用数值区间校验，这里补齐离散数量约束。
  for (const key of ['logo', 'presenter', 'chapter', 'badge'] as const) {
    if (!Number.isInteger(policy[key].max)) {
      throw new Error(`Designer ${manifest.id}: policy.${key}.max must be an integer`)
    }
  }

  if (!Number.isInteger(dna.maxDecorations)) {
    throw new Error(`Designer ${manifest.id}: dna.maxDecorations must be an integer`)
  }

  const families = indexManifestEntries(
    manifest.families,
    (id) => {
      const family = validateUiFamilyPreset(
        readSkillJson(rootDir, 'families', `${id}.json`)
      )

      if (family.id !== id) {
        throw new Error(
          `Designer ${manifest.id}: family file ${id}.json declares ${family.id}`
        )
      }

      if (!family.fonts.title || !family.fonts.body) {
        throw new Error(`Designer ${manifest.id}: family ${id} has empty fonts`)
      }

      return family
    },
    'families'
  )

  const archetypes = indexManifestEntries(
    manifest.archetypes,
    (id) => {
      const archetype = validateLayoutArchetypeSpec(
        readSkillJson(rootDir, 'archetypes', `${id}.json`)
      )

      if (archetype.id !== id) {
        throw new Error(
          `Designer ${manifest.id}: archetype file ${id}.json declares ${archetype.id}`
        )
      }

      for (const slot of archetype.slots) {
        if (
          (slot.maxLines !== undefined && !Number.isInteger(slot.maxLines)) ||
          (slot.maxChars !== undefined && !Number.isInteger(slot.maxChars))
        ) {
          throw new Error(
            `Designer ${manifest.id}: ${id}.${slot.id} has a non-integer text limit`
          )
        }
      }

      return archetype
    },
    'archetypes'
  )

  const prompts = indexManifestEntries(
    manifest.promptFiles,
    (file) => {
      const prompt = readSkillFile(rootDir, 'prompts', file)

      if (!prompt.trim()) {
        throw new Error(`Designer ${manifest.id}: empty prompt ${file}`)
      }

      return prompt
    },
    'promptFiles'
  )

  const skillMarkdown = readSkillFile(rootDir, 'SKILL.md')

  if (!skillMarkdown.trim()) {
    throw new Error(`Designer ${manifest.id}: empty SKILL.md`)
  }

  return {
    manifest,
    dna,
    policy,
    skillMarkdown,
    families,
    archetypes,
    prompts,
    rootDir
  }
}

function scanDesignerSkills(baseDir?: string): DesignerCatalog {
  const root = resolveSkillRoot(baseDir)
  const cached = catalogCache.get(root)

  if (cached) return cached

  const result: DesignerCatalog = new Map()

  if (!fs.existsSync(root)) {
    return result
  }

  const rootStat = fs.lstatSync(root)

  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error(`Invalid designer skills root: ${root}`)
  }

  const conflicts = new Set<string>()
  const entries = fs.readdirSync(root, { withFileTypes: true })

  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue

    const packageDir = path.join(root, entry.name)

    if (!fs.existsSync(path.join(packageDir, 'manifest.json'))) continue

    try {
      const bundle = loadDesignerPackage(packageDir)
      const id = bundle.manifest.id

      // 重复 ID 的所有包一起隔离，避免扫描顺序决定实际使用的策略。
      if (result.has(id) || conflicts.has(id)) {
        conflicts.add(id)
        result.delete(id)
        throw new Error(`Duplicate designer ID: ${id}`)
      }

      result.set(id, bundle)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)

      console.warn(`[designer-registry] Ignoring invalid package ${packageDir}: ${reason}`)
    }
  }

  catalogCache.set(root, result)

  return result
}

export function listDesignerSkills(baseDir?: string): DesignerSkillSummary[] {
  return Array.from(scanDesignerSkills(baseDir).values(), ({ manifest }) => {
    const {
      id,
      displayName,
      version,
      domain,
      summary,
      families,
      archetypes,
      corpusStats
    } = manifest

    return structuredClone({
      id,
      displayName,
      version,
      domain,
      summary,
      families,
      archetypes,
      ...(corpusStats ? { corpusStats } : {})
    })
  })
}

export function getDesignerSkill(
  designerId: string,
  baseDir?: string
): DesignerSkillBundle {
  const id = assertSafeId(designerId, 'designerId')
  const bundle = scanDesignerSkills(baseDir).get(id)

  if (!bundle) {
    throw new Error(`Unknown, conflicting or invalid designer skill: ${id}`)
  }

  // 保护经过校验的缓存，调用者修改返回对象不会污染后续编译。
  return structuredClone(bundle)
}

export function clearDesignerSkillCache(): void {
  catalogCache.clear()
}
