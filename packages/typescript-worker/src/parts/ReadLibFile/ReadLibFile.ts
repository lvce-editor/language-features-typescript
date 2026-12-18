import * as GetLibFileUrl from '../GetLibFileUrl/GetLibFileUrl.ts'
import * as GetTextSync from '../GetTextSync/GetTextSync.ts'
import * as TypeScriptLibCache from '../TypeScriptLibCache/TypeScriptLibCache.ts'

const state: { libCache: Awaited<ReturnType<typeof TypeScriptLibCache.initialize>> | undefined } = {
  libCache: undefined,
}

export const initialize = async (): Promise<void> => {
  state.libCache?.close()
  state.libCache = undefined
  try {
    state.libCache = await TypeScriptLibCache.initialize(TypeScriptLibCache.getManifest())
  } catch {
    // The TypeScript worker can continue to read library files through the existing fallback.
    state.libCache = undefined
  }
}

export const readLibFile = (uri: string): string | undefined => {
  const url = GetLibFileUrl.getLibFileUrl(uri)
  if (!url) {
    return undefined
  }
  try {
    const cached = state.libCache && TypeScriptLibCache.read(state.libCache, url)
    if (cached !== undefined) {
      return cached
    }
  } catch {
    // An evicted or unavailable cache must not prevent library reads.
    state.libCache?.close()
    state.libCache = undefined
  }
  return GetTextSync.getTextSync(url)
}
