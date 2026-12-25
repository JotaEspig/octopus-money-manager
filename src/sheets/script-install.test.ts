import { describe, expect, it } from 'vitest'
import { INVESTMENTS_SCRIPT } from '@/investments/sheets/script'
import { FINANCE_SCRIPT, scriptHash, scriptSource } from './script-install'

describe('código enviado ao Apps Script', () => {
  it('lê o Code.gs de finanças, com onEdit e o menu', () => {
    const src = scriptSource(FINANCE_SCRIPT)
    expect(src).toContain('function onEdit(e)')
    expect(src).toContain('function installTriggers()')
  })

  it('lê o Code.gs de investimentos, com a atualização diária e o menu', () => {
    const src = scriptSource(INVESTMENTS_SCRIPT)
    expect(src).toContain('function dailyUpdate(')
    expect(src).toContain('function installTriggers(')
    expect(src).toContain(".createMenu('Carteira')")
  })

  it('o hash muda quando o código muda e é estável quando não muda', () => {
    const src = scriptSource()
    expect(scriptHash(src)).toBe(scriptHash(src))
    expect(scriptHash(src + '\n// mudança')).not.toBe(scriptHash(src))
  })
})
