import { describe, expect, it } from 'vitest'
import { isLockedFileError } from '../../../electron/main/ai/runtime/locked-file'

describe('isLockedFileError', () => {
  it('recognises uv failing to replace a python.exe that is in use or being scanned', () => {
    expect(isLockedFileError(new Error('uv.exe exited with code 2\ncause: Failed to persist temporary file to `C:\\x\\Scripts\\python.exe`: failed to persist temporary file: Acceso denegado. (os error 5)'))).toBe(true)
    expect(isLockedFileError(new Error('The process cannot access the file because it is being used by another process. (os error 32)'))).toBe(true)
    expect(isLockedFileError('Access is denied. (os error 5)')).toBe(true)
  })

  it('leaves other failures alone', () => {
    expect(isLockedFileError(new Error('No interpreter found for Python 3.10'))).toBe(false)
    expect(isLockedFileError(new Error('os error 50'))).toBe(false)
  })
})
