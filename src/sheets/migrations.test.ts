import { describe, expect, it } from 'vitest'
import { MIGRATIONS } from './migrations'
import { SCHEMA_VERSION } from './schema'

describe('registro de migrações', () => {
  it('toda versão até SCHEMA_VERSION tem entrada, sem buracos e sem passar dela', () => {
    expect(MIGRATIONS.map((m) => m.to)).toEqual(Array.from({ length: SCHEMA_VERSION }, (_, i) => i + 1))
  })
})
