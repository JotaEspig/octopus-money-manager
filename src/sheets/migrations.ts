/**
 * Registro de versões do schema. TODA versão ganha uma entrada, inclusive as
 * aditivas — sem isso não dá para dizer o que mudou entre duas versões.
 * Um teste falha se `SCHEMA_VERSION` subir sem entrada aqui.
 *
 * Cada migração parte SÓ da versão imediatamente anterior (v2→v3→v4, uma etapa
 * por vez). `touchesData: true` = desloca ou reinterpreta dado já gravado, e o
 * instalador se recusa a seguir sem migrar antes.
 */
export interface Migration {
  to: number
  title: string
  description: string
  touchesData: boolean
}

export const MIGRATIONS: Migration[] = [
  {
    to: 1,
    title: 'Instalação inicial',
    description: 'Abas Lançamentos, Contas, Categorias, Recorrências e Config.',
    touchesData: false,
  },
]
