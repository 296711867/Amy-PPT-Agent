import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(process.cwd())
const workflowDocPath = path.join(repoRoot, 'docs', 'DESIGNER-WORKFLOW.md')
const distillationDocPath = path.join(repoRoot, 'docs', 'DESIGNER-DISTILLATION.md')
const caseStudyDocPath = path.join(repoRoot, 'docs', 'design', 'designer-workflow-case-study.md')
const diagramSvgPath = path.join(repoRoot, 'docs', 'assets', 'designer-workflow-architecture.svg')
const workflowCliPath = path.join(repoRoot, 'scripts', 'designer-workflow', 'cli.py')

function findPython(): string | null {
  for (const candidate of ['python', 'python3']) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' })
    if (probe.status === 0) return candidate
  }
  return null
}

describe('Amy Designer Workflow 1.0 contracts & documentation hygiene', () => {
  it('keeps docs/DESIGNER-WORKFLOW.md pure, reusable across IPs, and covering all 8 stages', () => {
    const content = fs.readFileSync(workflowDocPath, 'utf8')

    for (const stage of ['## 01', '## 02', '## 03', '## 04', '## 05', '## 06', '## 07', '## 08']) {
      expect(content).toContain(stage)
    }

    expect(content).toContain('amy_compose_designer_deck')
    expect(content).toContain('amy_create_custom_deck')
    expect(content).toContain('amy://designers/workflow')
    expect(content).toContain('scripts/designer-workflow/cli.py')
    expect(content).toContain('passed')
    expect(content).toContain('failed')
    expect(content).toContain('not_run')

    // Pure SOP must never hardcode a single case-study IP or local filesystem path
    expect(content).not.toContain('星布谷地')
    expect(content).not.toContain('PlanetDeckRound')
    expect(content).not.toMatch(/[A-Za-z]:\\Users\\/)
  })

  it('documents accurate distill CLI flags and keeps public workflow docs free of local paths or PII', () => {
    const distillation = fs.readFileSync(distillationDocPath, 'utf8')
    expect(distillation).toContain('--portfolio')
    expect(distillation).toContain('--domain')
    expect(distillation).toContain('--private-out')
    expect(distillation).toContain('--public-out')
    expect(distillation).not.toContain('--source-dir')
    expect(distillation).not.toContain('--output-dir')
    expect(distillation).not.toContain('--private-report-dir')

    const caseStudy = fs.readFileSync(caseStudyDocPath, 'utf8')
    expect(caseStudy).toContain('96.000')
    expect(caseStudy).toContain('98.000')
    expect(caseStudy).toContain('I-27')
    expect(caseStudy).toContain('I-28')
    expect(caseStudy).not.toMatch(/[A-Za-z]:\\Users\\/)
    expect(caseStudy).not.toMatch(/[A-Za-z]:\/Users\//)

    const diagramSvg = fs.readFileSync(diagramSvgPath, 'utf8')
    expect(diagramSvg).toContain('<svg ')
    expect(diagramSvg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(diagramSvg).not.toContain('<script')
    expect(diagramSvg.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')).not.toMatch(/https?:\/\//i)
  })

  it('exposes zero-dependency --help and structured exit-code-2 JSON errors on scripts/designer-workflow/cli.py', () => {
    expect(fs.existsSync(workflowCliPath)).toBe(true)
    const python = findPython()
    if (!python) return

    for (const argv of [
      ['-B', '-S', workflowCliPath, '--help'],
      ['-B', '-S', workflowCliPath, 'fonts', '--help'],
      ['-B', '-S', workflowCliPath, 'frame', '--help'],
      ['-B', '-S', workflowCliPath, 'svg', '--help'],
      ['-B', '-S', workflowCliPath, 'verify', '--help']
    ]) {
      const res = spawnSync(python, argv, { encoding: 'utf8' })
      expect(res.status, res.stderr).toBe(0)
    }

    // Missing required arguments -> exit code 2 + structured JSON object on stdout
    const bad = spawnSync(python, ['-B', '-S', workflowCliPath, 'fonts'], { encoding: 'utf8' })
    expect(bad.status).toBe(2)
    const parsed = JSON.parse(bad.stdout.trim()) as {
      command: string
      status: string
      errors: Array<{ code: string }>
    }
    expect(parsed.command).toBe('fonts')
    expect(parsed.status).toBe('failed')
    expect(parsed.errors[0]?.code).toBe('ARGUMENT_ERROR')
  })
})
