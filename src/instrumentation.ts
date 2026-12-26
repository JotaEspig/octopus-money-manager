/**
 * Roda uma vez quando o servidor sobe. Liga os backups no Google Drive
 * (`src/backup/service.ts`): um ao subir (no máximo um por dia, por quem tem o
 * Drive conectado) e, com o servidor rodando, o semanal.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startBackupTimers } = await import('./backup/timers')
  startBackupTimers()
}
