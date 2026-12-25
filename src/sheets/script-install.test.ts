import { describe, expect, it } from 'vitest'
import { scriptHash, scriptSource } from './script-install'

describe('código enviado ao Apps Script', () => {
  it('lê o Code.gs do repositório, com onEdit e o menu', () => {
    const src = scriptSource()
    expect(src).toContain('function onEdit(e)')
    expect(src).toContain('function installTriggers()')
  })

  it('o hash muda quando o código muda e é estável quando não muda', () => {
    const src = scriptSource()
    expect(scriptHash(src)).toBe(scriptHash(src))
    expect(scriptHash(src + '\n// mudança')).not.toBe(scriptHash(src))
  })
})
