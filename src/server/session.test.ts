import { describe, expect, it } from 'vitest'
import { openSession, sealSession } from './session'

const SECRET = 'x'.repeat(40)

describe('sessão criptografada', () => {
  it('ida e volta preserva os campos', () => {
    const s = { refreshToken: 'rt', email: 'a@b.c', spreadsheets: { finance: 'abc', investments: 'def' } }
    expect(openSession(sealSession(s, SECRET), SECRET)).toEqual(s)
  })

  it('sem planilha escolhida, o mapa fica vazio', () => {
    expect(openSession(sealSession({ refreshToken: 'rt', email: 'a@b.c', spreadsheets: {} }, SECRET), SECRET)).toEqual({
      refreshToken: 'rt',
      email: 'a@b.c',
      spreadsheets: {},
    })
  })

  it('cookie antigo, com spreadsheetId solto, vira a planilha de finanças', () => {
    const legacy = { refreshToken: 'rt', email: 'a@b.c', spreadsheetId: 'abc' } as unknown as Parameters<typeof sealSession>[0]
    expect(openSession(sealSession(legacy, SECRET), SECRET)).toEqual({ refreshToken: 'rt', email: 'a@b.c', spreadsheets: { finance: 'abc' } })
  })

  it('ignora módulo desconhecido e valor que não é texto', () => {
    const odd = { refreshToken: 'rt', email: 'a@b.c', spreadsheets: { finance: 'abc', crypto: 'x', investments: 3 } } as unknown as Parameters<typeof sealSession>[0]
    expect(openSession(sealSession(odd, SECRET), SECRET)?.spreadsheets).toEqual({ finance: 'abc' })
  })

  it('cada selagem usa IV novo', () => {
    const s = { refreshToken: 'rt', email: 'a@b.c', spreadsheets: {} }
    expect(sealSession(s, SECRET)).not.toBe(sealSession(s, SECRET))
  })

  it('rejeita outro segredo, adulteração e lixo', () => {
    const sealed = sealSession({ refreshToken: 'rt', email: 'a@b.c', spreadsheets: {} }, SECRET)
    expect(openSession(sealed, 'y'.repeat(40))).toBeNull()
    const [v, iv, body, tag] = sealed.split('.')
    const flipped = body!.slice(0, -2) + (body!.endsWith('AA') ? 'BB' : 'AA')
    expect(openSession([v, iv, flipped, tag].join('.'), SECRET)).toBeNull()
    expect(openSession('lixo', SECRET)).toBeNull()
    expect(openSession(undefined, SECRET)).toBeNull()
  })
})
