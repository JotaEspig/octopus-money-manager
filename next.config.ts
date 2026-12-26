import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // `googleapis` é pesado e depende de APIs do Node — fora do bundle das rotas de API.
  serverExternalPackages: ['googleapis'],
  // As migrações do banco (drizzle/) são lidas ao abrir a conexão: precisam ir junto no deploy.
  outputFileTracingIncludes: { '/**': ['./drizzle/**'] },
  // O indicador do dev ficava sobre a barra de navegação no celular.
  devIndicators: false,
  // As telas de finanças moraram na raiz antes da Visão geral; favoritos antigos continuam valendo.
  redirects() {
    return ['stats', 'accounts', 'categories', 'more'].map((page) => ({ source: `/${page}`, destination: `/financas/${page}`, permanent: false }))
  },
}

export default nextConfig
