export interface PetPoint { x: number; y: number }
export interface PetSize { width: number; height: number }

/** Convert CSS pointer coordinates to WebGL's bottom-up backing-buffer coordinates. */
export function petCanvasPixel(point: PetPoint, bounds: PetSize & { left: number; top: number }, buffer: PetSize): PetPoint | null {
  const values = [point.x, point.y, bounds.left, bounds.top, bounds.width, bounds.height, buffer.width, buffer.height]
  if (!values.every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0 || buffer.width <= 0 || buffer.height <= 0) return null
  if (point.x < bounds.left || point.x >= bounds.left + bounds.width || point.y < bounds.top || point.y >= bounds.top + bounds.height) return null
  return {
    x: Math.floor((point.x - bounds.left) * buffer.width / bounds.width),
    y: buffer.height - 1 - Math.floor((point.y - bounds.top) * buffer.height / bounds.height),
  }
}

/** Keep a draggable pet or popup reachable even after moving to a smaller viewport. */
export function clampPetPosition(point: PetPoint, size: PetSize, viewport: PetSize, margin = 8): PetPoint {
  const coordinate = (value: number, extent: number, available: number) => {
    const room = Math.max(0, (Number.isFinite(available) ? available : 0) - Math.max(0, Number.isFinite(extent) ? extent : 0))
    const inset = Math.min(Math.max(0, Number.isFinite(margin) ? margin : 0), room / 2)
    return Math.max(inset, Math.min(room - inset, Number.isFinite(value) ? value : inset))
  }
  return {
    x: coordinate(point.x, size.width, viewport.width),
    y: coordinate(point.y, size.height, viewport.height),
  }
}

export function isPetDragTarget(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && !target.closest(
    'button, input, select, textarea, a, [contenteditable="true"], [data-pet-no-drag], .argnori-pat-surface',
  )
}
