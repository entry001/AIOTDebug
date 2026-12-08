import type { WebrtcStatsSnapshot } from '@aiotdebug/shared'

const latest = new Map<string, WebrtcStatsSnapshot>()

/** 诊断任务读取最近一次 getStats()，不从界面 DOM 反推。 */
export function getWebrtcStats(sessionId: string): WebrtcStatsSnapshot | null {
  return latest.get(sessionId) ?? null
}

export function setWebrtcStats(sessionId: string, stats: WebrtcStatsSnapshot | null): void {
  if (!stats) {
    latest.delete(sessionId)
    return
  }
  latest.set(sessionId, stats)
}
