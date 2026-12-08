/** Image types the AI takes as references (PNG, JPG, WebP). Pure, so it is tested on its own. */
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** Mime type of a file (by its type, else by its extension), or null when it is not an image the AI takes. */
export function imageMime(name: string, type: string): string | null {
  if (Object.values(IMAGE_TYPES).includes(type)) return type
  return IMAGE_TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? null
}
