import path from 'node:path'
import { getResourcesRoot, getUserDataRoot, isDevMode } from '@server/env'
import { SYSTEM_SKILLS_SOURCE_PATH } from './contract'

export const resolveBuiltinSkillsSourcePath = (): string => path.join(getResourcesRoot(), 'skills')

export const resolveInstalledSkillsPath = (): string =>
  path.join(getUserDataRoot(), isDevMode() ? 'skills-dev' : 'skills')

export const getSystemSkillsSourcePath = (): string => SYSTEM_SKILLS_SOURCE_PATH
