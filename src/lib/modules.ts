/** As duas áreas que gravam dados; a Visão geral só lê das duas. */
export const MODULES = ['finance', 'investments'] as const
export type Module = (typeof MODULES)[number]

export const MODULE_LABELS: Record<Module, string> = {
  finance: 'Finanças',
  investments: 'Investimentos',
}

/** Onde cada módulo vive na interface. */
export const MODULE_PATHS: Record<Module, string> = {
  finance: '/financas',
  investments: '/investimentos',
}
