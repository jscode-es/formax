/**
 * Windows refused a file that is in use or being scanned (ERROR_ACCESS_DENIED, os error 5, or a
 * sharing violation, os error 32). uv reports it when it cannot replace a python.exe: an earlier
 * attempt still holds it, or the antivirus is scanning the new file. Worth a short retry.
 */
export function isLockedFileError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.message}\n${String((err as { cause?: unknown }).cause ?? '')}` : String(err)
  return /os error (5|32)\b|Access is denied|Acceso denegado|being used by another process/i.test(text)
}
