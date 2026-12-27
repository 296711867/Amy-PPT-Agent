import { describe, expect, it } from 'vitest'
import {
  buildBasePageStyleTag,
  buildFitScript,
  DEFAULT_MOTION_SCRIPT
} from '../../../src/main/presentation/html/page-shell'
import { SLIDE_SIZE_PRESETS } from '@shared/slide-size'

describe('page-shell fitPage and motion safety', () => {
  const wide16x9 = SLIDE_SIZE_PRESETS.find((preset) => preset.id === 'wide-16-9')!

  it('stretches single creative root child inside main[data-role="content"] to full canvas height', () => {
    const styleTag = buildBasePageStyleTag(wide16x9)
    expect(styleTag).toContain('.ppt-page-content > [data-page-scaffold="1"] > main[data-role="content"]')
    expect(styleTag).toContain('> :only-child')
    expect(styleTag).toContain('min-height: 100%')
  })

  it('suppresses non-SVG transforms while fitPage measures overflow and restores fonts on zero-effect shrink', () => {
    const styleTag = buildBasePageStyleTag(wide16x9)
    const fitScript = buildFitScript(wide16x9)
    expect(styleTag).toContain('.ppt-page-root.ppt-measuring .ppt-page-content :not(svg):not(svg *)')
    expect(fitScript).toContain('root.classList.add("ppt-measuring")')
    expect(fitScript).toContain('root.classList.remove("ppt-measuring")')
    expect(fitScript).toContain('measuredContent.scrollHeight >= initialScrollH')
  })

  it('does not animate full-height scaffold section or content wrappers in legacy motion fallback', () => {
    expect(DEFAULT_MOTION_SCRIPT).not.toContain('section, section > *')
    expect(DEFAULT_MOTION_SCRIPT).toContain('[data-page-scaffold="1"]')
  })
})
