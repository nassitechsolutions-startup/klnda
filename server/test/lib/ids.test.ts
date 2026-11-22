import { describe, expect, it } from 'vitest'
import { firstMalformedIdParam, isIdParamName, isUuid } from '../../src/lib/ids.js'

const A_UUID = '3f2b8c1e-9d4a-4b7e-8f60-1a2b3c4d5e6f'

describe('isUuid', () => {
  it('accepts a uuid in either case', () => {
    expect(isUuid(A_UUID)).toBe(true)
    expect(isUuid(A_UUID.toUpperCase())).toBe(true)
  })

  it.each(['', 'svc-1', `${A_UUID} `, `${A_UUID}0`, A_UUID.replaceAll('-', ''), '3f2b8c1e-9d4a-4b7e-8f60-1a2b3c4d5e6g'])('rejects %j', (value) => {
    expect(isUuid(value)).toBe(false)
  })

  it('rejects what is not a string', () => {
    expect(isUuid(undefined)).toBe(false)
    expect(isUuid(42)).toBe(false)
    expect(isUuid([A_UUID])).toBe(false)
  })
})

describe('isIdParamName', () => {
  it('treats id and names ending in Id as identifiers, and nothing else', () => {
    expect(isIdParamName('id')).toBe(true)
    expect(isIdParamName('businessId')).toBe(true)
    expect(isIdParamName('slug')).toBe(false)
    expect(isIdParamName('kind')).toBe(false)
    expect(isIdParamName('identity')).toBe(false)
  })
})

describe('firstMalformedIdParam', () => {
  it('names the first identifier that is not a uuid', () => {
    expect(firstMalformedIdParam({ slug: 'salon', id: 'x' })).toBe('id')
  })

  it('ignores parameters that are not identifiers, and passes well-formed ones', () => {
    expect(firstMalformedIdParam({ slug: 'not-a-uuid', id: A_UUID })).toBeUndefined()
    expect(firstMalformedIdParam(undefined)).toBeUndefined()
    expect(firstMalformedIdParam({})).toBeUndefined()
  })
})
