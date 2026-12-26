import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { users } from '@/db/schema'
import { SetupError } from '@/lib/env'

/**
 * De quem são os dados nos MCPs e scripts (sem cookie de sessão): o único
 * usuário do banco local, ou o de `OCTOPUS_USER_EMAIL` se houver mais de um.
 */
export async function localUserId(db: Db): Promise<string> {
  const email = process.env.OCTOPUS_USER_EMAIL?.trim()
  if (email) {
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
    if (!row) throw new SetupError(`Nenhum usuário com o e-mail ${email} no banco. Entre uma vez pelo app com essa conta.`)
    return row.id
  }
  const rows = await db.select({ id: users.id }).from(users).limit(2)
  if (rows.length === 0) throw new SetupError('O banco ainda não tem usuário. Entre uma vez pelo app (npm run dev) ou rode npm run migrate:sheets.')
  if (rows.length > 1) throw new SetupError('O banco tem mais de um usuário: defina OCTOPUS_USER_EMAIL com o e-mail de quem o MCP deve usar.')
  return rows[0]!.id
}
