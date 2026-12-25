import { describe, expect, it } from 'vitest'
import { openSession, sealSession } from './session'

const SECRET = 'x'.repeat(40)

describe('sessão criptografada', () => {
  it('ida e volta preserva os campos', () => {
    const s = { refreshToken: 'rt', email: 'a@b.c', spreadsheetId: 'abc' }
    expect(openSession(sealSession(s, SECRET), SECRET)).toEqual(s)
  })

  it('sem planilha escolhida, o campo fica ausente', () => {
    expect(openSession(sealSession({ refreshToken: 'rt', email: 'a@b.c' }, SECRET), SECRET)).toEqual({ refreshToken: 'rt', email: 'a@b.c' })
  })

  it('cada selagem usa IV novo', () => {
    const s = { refreshToken: 'rt', email: 'a@b.c' }
    expect(sealSession(s, SECRET)).not.toBe(sealSession(s, SECRET))
  })

  it('rejeita outro segredo, adulteração e lixo', () => {
    const sealed = sealSession({ refreshToken: 'rt', email: 'a@b.c' }, SECRET)
    expect(openSession(sealed, 'y'.repeat(40))).toBeNull()
    const [v, iv, body, tag] = sealed.split('.')
    const flipped = body!.slice(0, -2) + (body!.endsWith('AA') ? 'BB' : 'AA')
    expect(openSession([v, iv, flipped, tag].join('.'), SECRET)).toBeNull()
    expect(openSession('lixo', SECRET)).toBeNull()
    expect(openSession(undefined, SECRET)).toBeNull()
  })
})
