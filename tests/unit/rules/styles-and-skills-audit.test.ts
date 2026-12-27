import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readStylePackage } from '../../../src/main/styles/style-package'

const REPO_ROOT = process.cwd()
const STYLES_DIR = path.join(REPO_ROOT, 'resources', 'styles')
const SKILLS_DIR = path.join(REPO_ROOT, 'resources', 'skills')

function walkFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) results.push(...walkFiles(full))
    else results.push(full)
  }
  return results
}

describe('Bundled Curated Designer Styles (40) & System Skills Audit', () => {
  it('bundles all 40 Pangmen-grade curated styles with valid packages, multi-slide previews, and unified rules deference', async () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(STYLES_DIR, 'manifest.json'), 'utf8')
    ) as { version: string }
    const manifestMajor = Number(String(manifest.version).split('.')[0] || 0)
    expect(manifestMajor).toBeGreaterThanOrEqual(6)

    const styleDirs = fs
      .readdirSync(STYLES_DIR)
      .filter((name) => fs.statSync(path.join(STYLES_DIR, name)).isDirectory())

    expect(styleDirs.length).toBeGreaterThanOrEqual(40)
    expect(styleDirs).toContain('minimal-white')
    expect(styleDirs).toContain('corporate-clean')
    expect(styleDirs).toContain('business-navy-gold')
    expect(styleDirs).toContain('mckinsey-consulting-noimg')

    const violations: string[] = []
    for (const dir of styleDirs) {
      const fullDir = path.join(STYLES_DIR, dir)
      try {
        const pkg = await readStylePackage(fullDir)
        if (!pkg.previewPath) {
          violations.push(`${dir}: missing preview.html`)
        } else {
          const previewHtml = fs.readFileSync(pkg.previewPath, 'utf8')
          for (const anchor of ['id="slide-1"', 'id="slide-2"', 'id="slide-3"', 'id="slide-4"', 'id="slide-5"']) {
            if (!previewHtml.includes(anchor)) {
              violations.push(`${dir}: preview.html missing ${anchor}`)
            }
          }
        }
        const content = pkg.skillMarkdown
        if (/PPT_STYLE_CONTRACT_V3/i.test(content)) {
          violations.push(`${dir}: contains legacy PPT_STYLE_CONTRACT_V3 block`)
        }
        if (/data-ppt-text-role=["']auxiliary["']/i.test(content)) {
          violations.push(`${dir}: contains auxiliary 12px loophole`)
        }
        if (!content.includes('统一规则声明')) {
          violations.push(`${dir}: missing unified rules deference note`)
        }
      } catch (err) {
        violations.push(`${dir}: package invalid (${err instanceof Error ? err.message : String(err)})`)
      }
    }
    expect(violations).toEqual([])
  })

  it('bumps all system skill versions to >= 3.0.0 and removes 12px auxiliary loopholes', () => {
    const files = walkFiles(SKILLS_DIR)
    const skillJsons = files.filter((file) => path.basename(file) === 'skill.json')
    expect(skillJsons.length).toBeGreaterThanOrEqual(10)

    for (const file of skillJsons) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { version: string; name: string }
      const major = Number(String(parsed.version).split('.')[0] || 0)
      expect(major, `${parsed.name} skill.json should be bumped to >= 3.x`).toBeGreaterThanOrEqual(3)
    }

    const mdFiles = files.filter((file) => file.endsWith('.md'))
    const leakySkills: string[] = []
    for (const file of mdFiles) {
      const content = fs.readFileSync(file, 'utf8')
      if (/data-ppt-text-role=["']auxiliary["']|12–17px|12-17px|10-12px/i.test(content)) {
        leakySkills.push(path.relative(SKILLS_DIR, file))
      }
    }
    expect(leakySkills).toEqual([])
  })
})
