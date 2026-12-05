/**
 * Which running engines to stop before starting another one. Pure, so it is tested without
 * processes.
 *
 * Every managed model loads its weights on the GPU and keeps them while its engine runs. On a
 * consumer card two models do not fit together: Windows then spills VRAM into system memory and
 * the active model slows down by an order of magnitude (seen on a 12 GB RTX 5070: HunyuanDiT went
 * from ~2 s to tens of seconds per step while TripoSG stayed loaded). So only one model is kept:
 * idle engines are stopped (they restart, loading again, when needed); an engine with a job in
 * flight is never interrupted.
 */
export function enginesToStop<Id extends string>(running: readonly { id: Id; busy: boolean }[], starting: Id): Id[] {
  return running.filter((e) => e.id !== starting && !e.busy).map((e) => e.id)
}
