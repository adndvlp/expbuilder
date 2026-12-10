// Extra canvas space (in stage coords) so Transformer handles at node edges
// are never clipped by the canvas boundary.
export const HANDLE_PAD = 10;

export type CanvasContextMenuRequest = {
  clientX: number;
  clientY: number;
  canvasX: number;
  canvasY: number;
  componentId: string | null;
};
