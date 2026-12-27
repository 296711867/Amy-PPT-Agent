import { rpcBus as ipcMain } from '@server/rpc-bus'
import log from '@server/logger'
import type { IpcContext } from '../ipc/context'
import { JobCoordinator, sessionLockKey } from '../agent-runtime'
import { nanoid } from 'nanoid'
import {
  createBlankSessionPage,
  duplicateSessionPage,
  loadEditableSessionPages,
  persistManagedPages,
  renameSessionPageTitle
} from './page-management-service'
import { migrateLegacyPageOutlinesToSourceSkeletons } from './page-outline-utils'
import {
  ensureHistoryBaselineSafe,
  recordHistoryOperationStrict
} from '../history/git-history-service'

const recordHistoryOperationBestEffort = async (
  ctx: IpcContext,
  operation: Parameters<typeof recordHistoryOperationStrict>[1]
): Promise<void> => {
  try {
    await recordHistoryOperationStrict(ctx.db, operation)
  } catch (error) {
    log.warn('[session:page-management] history record failed after commit', {
      sessionId: operation.sessionId,
      type: operation.type,
      scope: operation.scope,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

const runWithSessionWriteLease = async <T>(
  coordinator: JobCoordinator,
  sessionId: string,
  operation: string,
  task: () => Promise<T>
): Promise<T> => {
  const reservation = await coordinator.reserve({
    jobId: `page-management:${operation}:${nanoid(10)}`,
    domain: 'edit',
    owner: { kind: 'session', id: sessionId },
    claims: { write: [sessionLockKey(sessionId)] },
    wait: 'fail'
  })
  if (reservation.status === 'busy') {
    throw new Error('当前会话已有页面操作正在进行。')
  }
  try {
    return await task()
  } finally {
    reservation.lease.release()
  }
}

export function registerPageManagementHandlers(ctx: IpcContext, coordinator: JobCoordinator): void {
  ipcMain.handle('session:migratePageOutlinesToSourceSkeletons', async (_event, payload) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    return runWithSessionWriteLease(coordinator, sessionId, 'migrate-outline', () =>
      migrateLegacyPageOutlinesToSourceSkeletons(ctx.db, sessionId)
    )
  })

  ipcMain.handle('session:reorderPages', async (_event, payload) => {
    const { sessionId, orderedPageIds, selectedPageId } = payload as {
      sessionId: string
      orderedPageIds: string[]
      selectedPageId?: string
    }
    return runWithSessionWriteLease(coordinator, sessionId, 'reorder', async () => {
      const { projectDir, indexPath, deckTitle, pages } = await loadEditableSessionPages(
        ctx,
        sessionId
      )
      if (orderedPageIds.length !== pages.length) {
        throw new Error('orderedPageIds length mismatch')
      }
      const pageMap = new Map(pages.map((p) => [p.id, p]))
      const uniqueOrderedIds = new Set(orderedPageIds)
      if (uniqueOrderedIds.size !== orderedPageIds.length) {
        throw new Error('orderedPageIds contains duplicate page ids')
      }
      for (const id of orderedPageIds) {
        if (!pageMap.has(id)) throw new Error(`Unknown page id: ${id}`)
      }
      const beforeOrder = pages.map((p) => ({
        id: p.id,
        pageNumber: p.pageNumber,
        pageId: p.pageId,
        title: p.title
      }))
      const reordered = orderedPageIds.map((id) => {
        return pageMap.get(id)!
      })
      const afterOrder = reordered.map((p, index) => ({
        id: p.id,
        pageNumber: index + 1,
        pageId: p.pageId,
        title: p.title
      }))
      const movedPages = afterOrder
        .map((item, index) => {
          const fromIndex = beforeOrder.findIndex((x) => x.id === item.id)
          return {
            id: item.id,
            title: item.title,
            from: fromIndex >= 0 ? fromIndex + 1 : null,
            to: index + 1
          }
        })
        .filter((item) => item.from !== item.to)
      const shrinkTitle = (title: string): string => {
        const clean = title.replace(/\s+/g, ' ').trim()
        if (clean.length <= 16) return clean
        return `${clean.slice(0, 16)}…`
      }
      const movedPreview = movedPages
        .slice(0, 2)
        .map((item) => `P${item.from}->P${item.to}《${shrinkTitle(item.title)}》`)
        .join('；')
      const operationPrompt =
        movedPages.length > 0
          ? `调整页面顺序：${movedPreview}${movedPages.length > 2 ? `；等 ${movedPages.length} 项` : ''}`
          : '调整页面顺序（位置未变化）'
      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)

      const result = await persistManagedPages(ctx, {
        sessionId,
        projectDir,
        indexPath,
        deckTitle,
        pages: reordered,
        operation: 'reorder',
        prompt: operationPrompt
      })
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'reorder',
        scope: 'session',
        projectDir,
        prompt: operationPrompt,
        metadata: {
          changedPageIds: result.map((p) => p.id),
          selectedPageId: selectedPageId || null,
          totalPages: result.length,
          movedCount: movedPages.length,
          movedPages,
          beforeOrder,
          afterOrder
        }
      })

      return {
        ok: true,
        generatedPages: result.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: selectedPageId || null
      }
    })
  })

  ipcMain.handle('session:deletePages', async (_event, payload) => {
    const { sessionId, pageIds, selectedPageId } = payload as {
      sessionId: string
      pageIds: string[]
      selectedPageId?: string
    }
    return runWithSessionWriteLease(coordinator, sessionId, 'delete', async () => {
      const { projectDir, indexPath, deckTitle, pages } = await loadEditableSessionPages(
        ctx,
        sessionId
      )
      if (!pageIds.length) throw new Error('pageIds is empty')
      const pageMap = new Map(pages.map((p) => [p.id, p]))
      const uniqueDeleteIds = new Set(pageIds)
      if (uniqueDeleteIds.size !== pageIds.length) {
        throw new Error('pageIds contains duplicate page ids')
      }
      for (const id of pageIds) {
        if (!pageMap.has(id)) throw new Error(`Unknown page id: ${id}`)
      }
      if (pages.length - uniqueDeleteIds.size < 1) throw new Error('Cannot delete last page')
      const deleteSet = new Set(pageIds)
      const beforeOrder = pages.map((p) => ({
        id: p.id,
        pageNumber: p.pageNumber,
        pageId: p.pageId,
        title: p.title
      }))
      const firstDeletedIndex = pages.findIndex((p) => deleteSet.has(p.id))
      const remaining = pages.filter((p) => !deleteSet.has(p.id))
      const deletedPages = pages.filter((p) => deleteSet.has(p.id))
      const afterOrder = remaining.map((p, index) => ({
        id: p.id,
        pageNumber: index + 1,
        pageId: p.pageId,
        title: p.title
      }))
      const shrinkTitle = (title: string): string => {
        const clean = title.replace(/\s+/g, ' ').trim()
        if (clean.length <= 16) return clean
        return `${clean.slice(0, 16)}…`
      }
      const deletedPreview = deletedPages
        .slice(0, 3)
        .map((item) => `P${item.pageNumber}《${shrinkTitle(item.title)}》`)
        .join('；')
      const deletePrompt =
        deletedPages.length > 0
          ? `删除页面：${deletedPreview}${deletedPages.length > 3 ? `；等 ${deletedPages.length} 页` : ''}`
          : `删除页面：${pageIds.length} 页`
      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)

      const result = await persistManagedPages(ctx, {
        sessionId,
        projectDir,
        indexPath,
        deckTitle,
        pages: remaining,
        operation: 'delete',
        deletedPageIds: pageIds,
        prompt: deletePrompt
      })
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'delete',
        scope: 'session',
        projectDir,
        prompt: deletePrompt,
        metadata: {
          deletedPageIds: pageIds,
          selectedPageId: selectedPageId || null,
          deletedCount: pageIds.length,
          totalPagesAfterDelete: result.length,
          beforeOrder,
          afterOrder
        }
      })

      let newSelectedId = selectedPageId || null
      if (selectedPageId && deleteSet.has(selectedPageId)) {
        const nextIndex = Math.min(Math.max(firstDeletedIndex, 0), result.length - 1)
        newSelectedId = result.length > 0 ? result[nextIndex].id : null
      }

      return {
        ok: true,
        generatedPages: result.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: newSelectedId
      }
    })
  })

  ipcMain.handle('session:createBlankPage', async (_event, payload) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const sourcePageId = typeof record.sourcePageId === 'string' ? record.sourcePageId.trim() : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    if (!sourcePageId) throw new Error('sourcePageId 不能为空')
    return runWithSessionWriteLease(coordinator, sessionId, 'add-blank', async () => {
      const { projectDir, pages } = await loadEditableSessionPages(ctx, sessionId)
      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)
      const sourcePage = pages.find(
        (page) => page.id === sourcePageId || page.pageId === sourcePageId
      )
      const result = await createBlankSessionPage(ctx, {
        sessionId,
        sourcePageId
      })
      const prompt = sourcePage
        ? `新增空白页：复制 P${sourcePage.pageNumber}《${sourcePage.title}》`
        : '新增空白页'
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'addPage',
        scope: 'session',
        projectDir,
        prompt,
        metadata: {
          addPage: true,
          blankPage: true,
          sourcePageId,
          selectedPageId: result.selectedPageId,
          totalPages: result.pages.length
        }
      })

      return {
        ok: true,
        generatedPages: result.pages.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: p.html || '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: result.selectedPageId
      }
    })
  })

  ipcMain.handle('session:duplicatePage', async (_event, payload) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const sourcePageId = typeof record.sourcePageId === 'string' ? record.sourcePageId.trim() : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    if (!sourcePageId) throw new Error('sourcePageId 不能为空')
    return runWithSessionWriteLease(coordinator, sessionId, 'duplicate', async () => {
      const { projectDir, pages } = await loadEditableSessionPages(ctx, sessionId)
      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)
      const sourcePage = pages.find(
        (page) => page.id === sourcePageId || page.pageId === sourcePageId
      )
      const result = await duplicateSessionPage(ctx, {
        sessionId,
        sourcePageId
      })
      const prompt = sourcePage
        ? `复制页面：P${sourcePage.pageNumber}《${sourcePage.title}》`
        : '复制页面'
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'addPage',
        scope: 'session',
        projectDir,
        prompt,
        metadata: {
          addPage: true,
          duplicatePage: true,
          sourcePageId,
          selectedPageId: result.selectedPageId,
          totalPages: result.pages.length
        }
      })

      return {
        ok: true,
        generatedPages: result.pages.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: p.html || '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: result.selectedPageId
      }
    })
  })

  ipcMain.handle('session:updatePageTitle', async (_event, payload) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const pageId = typeof record.pageId === 'string' ? record.pageId.trim() : ''
    const title = typeof record.title === 'string' ? record.title.replace(/\s+/g, ' ').trim() : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    if (!pageId) throw new Error('pageId 不能为空')
    if (!title) throw new Error('页面标题不能为空')

    return runWithSessionWriteLease(coordinator, sessionId, 'rename', async () => {
      const { projectDir, pages } = await loadEditableSessionPages(ctx, sessionId)
      const page = pages.find((item) => item.id === pageId || item.pageId === pageId)
      if (!page) throw new Error('未找到要修改标题的页面')
      if (page.title === title) {
        return {
          ok: true,
          generatedPages: pages.map((p) => ({
            id: p.id,
            pageNumber: p.pageNumber,
            pageId: p.pageId,
            title: p.title,
            contentOutline: p.contentOutline?.trim() || null,
            html: '',
            htmlPath: p.htmlPath,
            status: p.status,
            error: p.error
          })),
          selectedPageId: page.id
        }
      }

      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)
      const result = await renameSessionPageTitle(ctx, {
        sessionId,
        pageId,
        title
      })
      const prompt = `修改页面标题：P${page.pageNumber}《${page.title}》->《${title}》`
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'edit',
        scope: 'page',
        projectDir,
        prompt,
        metadata: {
          pageId: page.id,
          pageSlug: page.pageId,
          oldTitle: page.title,
          newTitle: title,
          selectedPageId: result.selectedPageId,
          titleEdit: true
        }
      })

      return {
        ok: true,
        generatedPages: result.pages.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: p.html || '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: result.selectedPageId
      }
    })
  })

  ipcMain.handle('session:updatePageOutline', async (_event, payload) => {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const sessionId = typeof record.sessionId === 'string' ? record.sessionId.trim() : ''
    const pageId = typeof record.pageId === 'string' ? record.pageId.trim() : ''
    const contentOutline =
      typeof record.contentOutline === 'string'
        ? record.contentOutline.replace(/\s+/g, ' ').trim()
        : ''
    if (!sessionId) throw new Error('sessionId 不能为空')
    if (!pageId) throw new Error('pageId 不能为空')

    return runWithSessionWriteLease(coordinator, sessionId, 'outline', async () => {
      const { projectDir, pages } = await loadEditableSessionPages(ctx, sessionId)
      const page = pages.find((item) => item.id === pageId || item.pageId === pageId)
      if (!page) throw new Error('未找到要修改大纲的页面')
      const oldOutline = page.contentOutline?.trim() || ''
      if (oldOutline === contentOutline) {
        return {
          ok: true,
          generatedPages: pages.map((p) => ({
            id: p.id,
            pageNumber: p.pageNumber,
            pageId: p.pageId,
            title: p.title,
            contentOutline: p.contentOutline?.trim() || null,
            html: '',
            htmlPath: p.htmlPath,
            status: p.status,
            error: p.error
          })),
          selectedPageId: page.id
        }
      }

      await ensureHistoryBaselineSafe(ctx.db, sessionId, projectDir)
      const [session, skeletons] = await Promise.all([
        ctx.db.getSession(sessionId),
        ctx.db.listSourcePageSkeletons(sessionId)
      ])
      const skeleton = skeletons.find((item) => item.page_number === page.pageNumber)
      const sourceDocumentPath =
        skeleton?.source_document_path ||
        session?.referenceDocumentPath ||
        session?.reference_document_path ||
        `legacy-outline:${sessionId}`
      if (contentOutline) {
        await ctx.db.upsertSourcePageSkeleton({
          sessionId,
          pageNumber: page.pageNumber,
          title: page.title,
          role: skeleton?.role || 'content',
          sourceDocumentPath,
          sourceDocumentName: skeleton?.source_document_name || session?.title || 'Manual outline',
          sourceHeading: contentOutline,
          headingLevel: skeleton?.heading_level || 1,
          lineStart: skeleton?.line_start || page.pageNumber,
          lineEnd: skeleton?.line_end || page.pageNumber,
          reason: null,
          confidence: skeleton?.confidence || 'medium'
        })
      } else {
        await ctx.db.deleteSourcePageSkeleton(sessionId, page.pageNumber)
      }

      let refreshedPages = pages
      try {
        refreshedPages = (await loadEditableSessionPages(ctx, sessionId)).pages
      } catch (error) {
        log.warn('[session:page-management] outline refresh failed after commit', {
          sessionId,
          pageId: page.id,
          error: error instanceof Error ? error.message : String(error)
        })
        refreshedPages = pages.map((item) =>
          item.id === page.id ? { ...item, contentOutline: contentOutline || null } : item
        )
      }
      const prompt = `修改页面大纲：P${page.pageNumber}《${page.title}》`
      await recordHistoryOperationBestEffort(ctx, {
        sessionId,
        type: 'edit',
        scope: 'page',
        projectDir,
        prompt,
        metadata: {
          pageId: page.id,
          pageSlug: page.pageId,
          oldOutline,
          newOutline: contentOutline,
          selectedPageId: page.id,
          outlineEdit: true
        }
      })

      return {
        ok: true,
        generatedPages: refreshedPages.map((p) => ({
          id: p.id,
          pageNumber: p.pageNumber,
          pageId: p.pageId,
          title: p.title,
          contentOutline: p.contentOutline?.trim() || null,
          html: p.html || '',
          htmlPath: p.htmlPath,
          status: p.status,
          error: p.error
        })),
        selectedPageId: page.id
      }
    })
  })
}
