import type { OAuth2Client } from '@/sheets/auth'

/**
 * Quem é a pessoa para o banco: o `sub` do Google (não muda, ao contrário do
 * e-mail). Sai do endpoint de dados do usuário do OpenID, que o escopo
 * `openid` já permite — serve para sessões e tokens anteriores ao banco, que
 * não guardaram o `sub`.
 */
export async function googleIdentity(auth: OAuth2Client): Promise<{ sub: string; email: string }> {
  const res = await auth.request<{ sub?: string; email?: string }>({ url: 'https://openidconnect.googleapis.com/v1/userinfo' })
  if (!res.data.sub) throw new Error('O Google não devolveu o identificador da conta.')
  return { sub: res.data.sub, email: res.data.email ?? '' }
}
