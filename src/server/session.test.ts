import { describe, expect, it } from 'vitest'
import { openSession, openText, sealSession, sealText } from './session'

const SECRET = 'x'.repeat(40)

describe('sessão criptografada', () => {
  it('ida e volta preserva os campos', () => {
    const s = { refreshToken: 'rt', email: 'a@b.c', sub: '123' }
    expect(openSession(sealSession(s, SECRET), SECRET)).toEqual(s)
  })

  it('cookie da época das planilhas continua abrindo (campos antigos ignorados, sem sub)', () => {
    const old = { refreshToken: 'rt', email: 'a@b.c', spreadsheets: { finance: 'abc' }, spreadsheetId: 'x' } as unknown as Parameters<typeof sealSession>[0]
    expect(openSession(sealSession(old, SECRET), SECRET)).toEqual({ refreshToken: 'rt', email: 'a@b.c' })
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

  it('texto cifrado (token do Drive) só abre com o mesmo segredo', () => {
    const sealed = sealText('refresh-token', SECRET)
    expect(sealed).not.toContain('refresh-token')
    expect(openText(sealed, SECRET)).toBe('refresh-token')
    expect(openText(sealed, 'z'.repeat(40))).toBeNull()
  })
})
