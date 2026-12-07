/**
 * Help › Report an issue: turns the form into a GitHub issue (ADR 0028).
 *
 * Option A (current): open GitHub's "new issue" page pre-filled through the issue
 * form templates in `.github/ISSUE_TEMPLATE/`. The app holds no token; the user
 * reviews and submits the issue with their own account.
 * Option B (future): send the draft to our own endpoint, which creates the issue.
 * Only `sendFeedback` changes; the dialog and the draft stay the same.
 */

export const ISSUES_REPOSITORY = 'https://github.com/jscode-es/formax'

export type FeedbackKind = 'bug' | 'feature'

export interface FeedbackDraft {
  kind: FeedbackKind
  title: string
  description: string
  /** Bug: steps to reproduce. Feature: use case / motivation. */
  details?: string
  /** Version, OS and hardware (only when the user agrees to include it). */
  system?: string
}

/** Issue form template per kind; its labels (bug / enhancement + needs-triage) are applied by GitHub. */
export const ISSUE_TEMPLATES: Record<FeedbackKind, string> = {
  bug: 'bug_report.yml',
  feature: 'feature_request.yml',
}

/** Browsers and GitHub reject very long URLs; keep well below ~8 KB. */
export const MAX_URL_LENGTH = 7000
export const MAX_TITLE_LENGTH = 120

const TRUNCATED = '\n\n…(truncated)'

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, Math.max(0, max - TRUNCATED.length)) + TRUNCATED
}

export function issueTitle(draft: FeedbackDraft): string {
  const prefix = draft.kind === 'bug' ? '[Bug] ' : '[Feature] '
  return prefix + draft.title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_LENGTH)
}

/** True when the draft has what the issue needs. */
export function isDraftValid(draft: FeedbackDraft): boolean {
  return draft.title.trim().length >= 4 && draft.description.trim().length >= 10
}

/**
 * URL of GitHub's new-issue page with the form fields pre-filled.
 * Field ids match the `id`s of the YAML issue forms.
 */
export function buildIssueUrl(draft: FeedbackDraft, repository = ISSUES_REPOSITORY): string {
  const fields: [string, string][] = [
    ['template', ISSUE_TEMPLATES[draft.kind]],
    ['title', issueTitle(draft)],
    ['description', draft.description.trim()],
  ]
  if (draft.details?.trim()) fields.push(['details', draft.details.trim()])
  if (draft.system?.trim()) fields.push(['system', draft.system.trim()])

  const base = `${repository}/issues/new?`
  const encode = (list: [string, string][]) => list.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
  let url = base + encode(fields)
  if (url.length <= MAX_URL_LENGTH) return url

  // Too long: shrink the free-text fields (largest first) until it fits.
  const shrinkable = new Set(['description', 'details', 'system'])
  for (let guard = 0; guard < 20 && url.length > MAX_URL_LENGTH; guard++) {
    let longest = -1
    fields.forEach(([key, value], i) => {
      if (shrinkable.has(key) && (longest < 0 || value.length > (fields[longest]?.[1].length ?? 0))) longest = i
    })
    const field = fields[longest]
    if (!field) break
    const [key, value] = field
    // Encoded text can be up to ~9x longer than the raw text (multi-byte), so cut generously.
    const excess = url.length - MAX_URL_LENGTH
    fields[longest] = [key, clip(value, Math.max(50, value.length - Math.ceil(excess / 2) - 50))]
    url = base + encode(fields)
  }
  return url
}

/** Delivers the draft. Option A: opens the pre-filled page in the system browser. */
export function sendFeedback(draft: FeedbackDraft): { url: string } {
  const url = buildIssueUrl(draft)
  // The main window's open handler hands http(s) links to the system browser.
  window.open(url, '_blank')
  return { url }
}
