import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // `googleapis` é pesado e depende de APIs do Node — fora do bundle das rotas de API.
  serverExternalPackages: ['googleapis'],
  // O indicador do dev ficava sobre a barra de navegação no celular.
  devIndicators: false,
}

export default nextConfig
