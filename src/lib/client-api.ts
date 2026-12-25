/**
 * Chamadas à API a partir do navegador. Erros viram `ApiError` com o que a
 * interface precisa: a mensagem, os erros por campo (422) e se foi conflito (409).
 */
export class ApiError extends Error {
  override name = 'ApiError'
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
    readonly conflict = false,
    readonly setup = false,
    /** A tela que falta antes do conteúdo: entrar com Google ou escolher a planilha. */
    readonly needs: 'login' | 'spreadsheet' | null = null,
    /** Lista de problemas de um arquivo recusado na importação. */
    readonly problems: string[] = [],
  ) {
    super(message)
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  } catch {
    throw new ApiError('Não consegui falar com o servidor do app. Ele está rodando?', 0)
  }
  if (res.status === 204) return undefined as T
  const body = (await res.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string>; conflict?: boolean; setup?: boolean; needs?: 'login' | 'spreadsheet'; problems?: string[] }
  if (!res.ok) throw new ApiError(body.error ?? `Erro ${res.status}`, res.status, body.fields, body.conflict, body.setup, body.needs ?? null, body.problems ?? [])
  return body as T
}
