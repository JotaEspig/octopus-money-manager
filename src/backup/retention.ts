/**
 * Quais backups manter no Drive: os 7 dias mais recentes, a última cópia de
 * cada uma das 8 semanas mais recentes e de cada um dos 12 meses mais
 * recentes. O resto (que o app criou) é apagado.
 */

export interface BackupFile {
  id: string
  /** `AAAA-MM-DD` do backup (do nome do arquivo). */
  date: string
}

export const KEEP = { daily: 7, weekly: 8, monthly: 12 } as const

function weekKey(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000)
  return monday.toISOString().slice(0, 10)
}

/** IDs a apagar. Vários arquivos no mesmo dia: fica só o último (o de maior id na ordem dada). */
export function filesToDelete(files: readonly BackupFile[]): string[] {
  const newestFirst = [...files].sort((a, b) => b.date.localeCompare(a.date))
  const keep = new Set<string>()
  const pick = (key: (f: BackupFile) => string, count: number) => {
    const seen = new Set<string>()
    for (const f of newestFirst) {
      const k = key(f)
      if (seen.has(k)) continue
      if (seen.size >= count) break
      seen.add(k)
      keep.add(f.id)
    }
  }
  pick((f) => f.date, KEEP.daily)
  pick((f) => weekKey(f.date), KEEP.weekly)
  pick((f) => f.date.slice(0, 7), KEEP.monthly)
  return files.filter((f) => !keep.has(f.id)).map((f) => f.id)
}
