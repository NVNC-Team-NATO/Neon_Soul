let loading: Promise<void> | undefined

declare global {
  interface Window { Live2DCubismCore?: unknown }
}

/** One Core script across React remounts and concurrent requests. */
export function loadCubismCore(): Promise<void> {
  if (window.Live2DCubismCore) return Promise.resolve()
  if (loading) return loading
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = `${import.meta.env.BASE_URL}cubism_sdk/Core/live2dcubismcore.js`
    script.async = true
    script.onload = () => {
      if (window.Live2DCubismCore) resolve()
      else { script.remove(); reject(new Error('Live2D Core did not initialize.')) }
    }
    script.onerror = () => {
      script.remove()
      reject(new Error('Unable to load Live2D Core.'))
    }
    document.head.append(script)
  }).catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}
