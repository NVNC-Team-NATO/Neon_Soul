import type { Live2DModel } from './engine.js';
import type { HeadPat, HeadPatPointerPhase } from './head-pat';

/** Bind the accessible head target to the moving Live2D model. */
export function bindHeadPat(
  surface: HTMLButtonElement,
  canvas: HTMLCanvasElement,
  model: Live2DModel,
  gesture: HeadPat,
  onComplete: () => void,
): () => void {
  let pointer: number | null = null;
  let keyboard = false;
  let keyboardStarted = 0;
  let lastInput = 0;
  let previousFrame = performance.now();
  let frame = 0;
  let disposed = false;
  let projected = false;
  let projectionHidden = false;
  let visibilityBeforeProjection = surface.style.visibility;
  const originalTouchAction = surface.style.touchAction;
  surface.style.touchAction = 'none';
  surface.dataset.patting = 'false';
  surface.dataset.progress = '0';
  surface.dataset.completions = String(gesture.completions);

  const clamp = (value: number, low: number, high: number) =>
    Math.max(low, Math.min(high, value));

  const stop = () => {
    const captured = pointer;
    pointer = null;
    keyboard = false;
    gesture.end();
    surface.dataset.patting = 'false';
    surface.dataset.progress = '0';
    if (captured !== null && surface.hasPointerCapture(captured)) {
      surface.releasePointerCapture(captured);
    }
  };

  const available = () => {
    if (
      disposed || !projected || !gesture.enabled || surface.disabled ||
      surface.matches(':disabled') || surface.getAttribute('aria-disabled') === 'true' ||
      surface.hidden || document.hidden ||
      !surface.isConnected || !canvas.isConnected ||
      surface.getClientRects().length === 0 || canvas.getClientRects().length === 0
    ) return false;
    const style = getComputedStyle(surface);
    const canvasStyle = getComputedStyle(canvas);
    return style.visibility !== 'hidden' && style.visibility !== 'collapse' &&
      canvasStyle.visibility !== 'hidden' && canvasStyle.visibility !== 'collapse';
  };

  const complete = () => {
    surface.dataset.completions = String(gesture.completions);
    onComplete();
  };

  const sample = (event: PointerEvent) => {
    const bounds = surface.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) / Math.max(1, bounds.width),
      y: (event.clientY - bounds.top) / Math.max(1, bounds.width),
      height: bounds.height / Math.max(1, bounds.width),
    };
  };

  const observe = (phase: HeadPatPointerPhase, event: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect();
    const point = model.canvasUVToModel(
      (event.clientX - bounds.left) / Math.max(1, bounds.width),
      (event.clientY - bounds.top) / Math.max(1, bounds.height),
    );
    const head = model.getPartsBounds(['Part9']);
    const target = surface.getBoundingClientRect();
    const inZone = Boolean(point && head &&
      point.x >= Math.min(head.left, head.right) &&
      point.x <= Math.max(head.left, head.right) &&
      point.y <= head.top && point.y >= head.top - (head.top - head.bottom) * 0.6);
    gesture.observePointer(
      phase, available(),
      event.clientX >= target.left && event.clientX <= target.right &&
        event.clientY >= target.top && event.clientY <= target.bottom,
      inZone, point?.x ?? 0, point?.y ?? 0,
    );
  };

  const pointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || pointer !== null || !available()) return;
    stop();
    pointer = event.pointerId;
    lastInput = performance.now();
    const point = sample(event);
    gesture.start(lastInput, point.x, point.y);
    observe('start', event);
    // Window listeners also cover synthetic events or unavailable capture.
    try { surface.setPointerCapture(event.pointerId); } catch { /* Detached pointer. */ }
    event.preventDefault();
  };

  const pointerMove = (event: PointerEvent) => {
    if (pointer !== event.pointerId) return;
    if (!available() || (event.buttons & 1) === 0) {
      observe('end', event);
      stop();
      return;
    }
    const point = sample(event);
    const leash = gesture.tuning().leashHeadWidths;
    if (point.x < -leash || point.x > 1 + leash ||
      point.y < -leash || point.y > point.height + leash) {
      observe('cancel', event);
      stop();
      return;
    }
    lastInput = performance.now();
    observe('move', event);
    if (gesture.move(lastInput, point.x, point.y)) complete();
    surface.dataset.patting = String(gesture.pressing);
    surface.dataset.progress = String(gesture.progress);
  };

  const pointerEnd = (event: PointerEvent) => {
    if (pointer !== event.pointerId) return;
    observe(event.type === 'pointercancel' ? 'cancel' : 'end', event);
    stop();
  };

  const captureLost = (event: PointerEvent) => {
    if (pointer !== event.pointerId) return;
    observe('lost', event);
    stop();
  };

  const isSpace = (event: KeyboardEvent) => event.code === 'Space' || event.key === ' ';
  const keyDown = (event: KeyboardEvent) => {
    if (!isSpace(event)) return;
    event.preventDefault();
    if (event.repeat || keyboard || document.activeElement !== surface || !available()) return;
    stop();
    keyboard = true;
    keyboardStarted = performance.now();
    gesture.start(keyboardStarted, 0.5, 0.2);
  };

  const keyUp = (event: KeyboardEvent) => {
    if (isSpace(event) && keyboard) {
      event.preventDefault();
      stop();
    }
  };

  const visibilityChanged = () => { if (document.hidden) stop(); };

  const updateProjection = () => {
    const parent = surface.parentElement;
    const head = model.getPartsBounds(['Part9']);
    if (!parent || canvas.parentElement !== parent || !head) return false;
    const bandBottom = head.top - (head.top - head.bottom) * 0.6;
    const corners = [
      model.modelToCanvasUV(head.left, head.top),
      model.modelToCanvasUV(head.right, head.top),
      model.modelToCanvasUV(head.left, bandBottom),
      model.modelToCanvasUV(head.right, bandBottom),
    ];
    if (corners.some(point => !point || !Number.isFinite(point.u) || !Number.isFinite(point.v)))
      return false;
    const valid = corners.filter((point): point is { u: number; v: number } => point !== null);
    const canvasRect = canvas.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    if (canvasRect.width <= 0 || canvasRect.height <= 0 ||
      parentRect.width <= 0 || parentRect.height <= 0) return false;
    const scaleX = parent.offsetWidth > 0 ? parentRect.width / parent.offsetWidth : 1;
    const scaleY = parent.offsetHeight > 0 ? parentRect.height / parent.offsetHeight : 1;
    const originX = parentRect.left + parent.clientLeft * scaleX;
    const originY = parentRect.top + parent.clientTop * scaleY;
    const rightEdge = originX + parent.clientWidth * scaleX;
    const bottomEdge = originY + parent.clientHeight * scaleY;
    const left = clamp(canvasRect.left + clamp(Math.min(...valid.map(p => p.u)), 0, 1) * canvasRect.width,
      originX, rightEdge);
    const right = clamp(canvasRect.left + clamp(Math.max(...valid.map(p => p.u)), 0, 1) * canvasRect.width,
      originX, rightEdge);
    const top = clamp(canvasRect.top + clamp(Math.min(...valid.map(p => p.v)), 0, 1) * canvasRect.height,
      originY, bottomEdge);
    const bottom = clamp(canvasRect.top + clamp(Math.max(...valid.map(p => p.v)), 0, 1) * canvasRect.height,
      originY, bottomEdge);
    if (right <= left || bottom <= top) return false;
    Object.assign(surface.style, {
      left: `${(left - originX) / scaleX + parent.scrollLeft}px`,
      top: `${(top - originY) / scaleY + parent.scrollTop}px`,
      width: `${(right - left) / scaleX}px`,
      height: `${(bottom - top) / scaleY}px`,
    });
    return true;
  };

  const update = (now: number) => {
    if (disposed) return;
    projected = updateProjection();
    if (!projected && !projectionHidden) {
      visibilityBeforeProjection = surface.style.visibility;
      surface.style.visibility = 'hidden';
      projectionHidden = true;
    } else if (projected && projectionHidden) {
      surface.style.visibility = visibilityBeforeProjection;
      projectionHidden = false;
    }
    if (!available() || (keyboard && document.activeElement !== surface)) {
      stop();
    } else if (keyboard) {
      if (gesture.move(now, 0.5 + Math.sin((now - keyboardStarted) / 100) * 0.3, 0.2)) complete();
      surface.dataset.patting = String(gesture.pressing);
      surface.dataset.progress = String(gesture.progress);
    } else if (now - lastInput > 140) {
      gesture.pressing = false;
      surface.dataset.patting = 'false';
    }
    gesture.velocity *= Math.exp(
      -Math.min(0.05, Math.max(0, now - previousFrame) / 1000) / gesture.tuning().strokeReleaseTau,
    );
    previousFrame = now;
    frame = requestAnimationFrame(update);
  };

  surface.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointermove', pointerMove);
  window.addEventListener('pointerup', pointerEnd);
  window.addEventListener('pointercancel', pointerEnd);
  surface.addEventListener('lostpointercapture', captureLost);
  surface.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  surface.addEventListener('blur', stop);
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', visibilityChanged);
  // React can disable the button between animation frames.
  const observer = new MutationObserver(() => { if (!available()) stop(); });
  observer.observe(surface, { attributes: true, attributeFilter: ['disabled', 'hidden', 'aria-disabled'] });
  frame = requestAnimationFrame(update);

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    stop();
    surface.removeEventListener('pointerdown', pointerDown);
    window.removeEventListener('pointermove', pointerMove);
    window.removeEventListener('pointerup', pointerEnd);
    window.removeEventListener('pointercancel', pointerEnd);
    surface.removeEventListener('lostpointercapture', captureLost);
    surface.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
    surface.removeEventListener('blur', stop);
    window.removeEventListener('blur', stop);
    document.removeEventListener('visibilitychange', visibilityChanged);
    if (projectionHidden) surface.style.visibility = visibilityBeforeProjection;
    surface.style.touchAction = originalTouchAction;
  };
}
