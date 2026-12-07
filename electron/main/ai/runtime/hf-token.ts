import { getKey } from '../remote/keys'

/**
 * Hugging Face token for gated weights (DINOv3 for TRELLIS.2, ADR 0028): the one saved in
 * AI › Manage models (encrypted with the OS keychain, like the cloud keys) or, failing that, the
 * environment: HF_TOKEN (standard), HUGGING_FACE_HUB_TOKEN (older name) or
 * HUGGINGFASE_PERSONAL_TOKEN. It is passed as HF_TOKEN to the download process and never on a
 * command line or in a log.
 */
const NAMES = ['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN', 'HUGGINGFASE_PERSONAL_TOKEN', 'HUGGINGFACE_PERSONAL_TOKEN'] as const

export function hfToken(env: NodeJS.ProcessEnv = process.env): string | null {
  for (const name of NAMES) {
    const value = env[name]?.trim()
    if (value) return value
  }
  return null
}

/** The saved token, else the environment's. */
export async function resolveHfToken(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return (await getKey('huggingface').catch(() => null)) ?? hfToken(env)
}

/** Environment for a process that downloads from Hugging Face. */
export async function hfEnv(env: NodeJS.ProcessEnv = process.env): Promise<Record<string, string>> {
  const token = await resolveHfToken(env)
  return token ? { HF_TOKEN: token } : {}
}

/** A download refused because the repository is gated (license not accepted, no or bad token). */
export function isGatedError(message: string): boolean {
  return /GatedRepoError|gated repo|awaiting a review|401 Client Error|403 Client Error|Access to model .* is restricted/i.test(message)
}

export function gatedMessage(repo: string, hasToken: boolean): string {
  return (
    `HF_GATED: Hugging Face denied access to ${repo}. ` +
    (hasToken
      ? `Check that your account has been approved at https://huggingface.co/${repo} and that the token can read gated repositories.`
      : `Accept its license at https://huggingface.co/${repo}, create a read token and save it in Settings › AI › Hugging Face token.`)
  )
}
