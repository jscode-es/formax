/**
 * Presses that start on a transform gizmo handle. The viewport engine marks them in the capture
 * phase before any brush or retopology tool sees the event, so those tools can ignore them and
 * the gizmo drag does not also paint, sculpt or draw. The transform buttons in the viewport
 * toolbar can show the gizmo in any workspace, also where a brush owns the pointer.
 */
const presses = new WeakSet<Event>()

export function markGizmoPress(e: Event): void {
  presses.add(e)
}

export function isGizmoPress(e: Event): boolean {
  return presses.has(e)
}
