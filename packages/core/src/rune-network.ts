// 桌面默认限制后台外联，只有专用本地入口改写全局 HTTP。
export const runeLocalOnly = process.env.OPENCODE_RUNE_LOCAL_ONLY === "1"
export const runeRestricted = runeLocalOnly || process.env.OPENCODE_RUNE_RESTRICT_NETWORK === "1"

function httpURL(value: string) {
  const url = URL.parse(value)
  return url && !url.username && !url.password && (url.protocol === "http:" || url.protocol === "https:") ? url : undefined
}

let directFetch: typeof globalThis.fetch | undefined

const denied = () => new Response(JSON.stringify({ error: { message: "Rune 联网限制已拒绝该 HTTP 请求。" } }), {
  status: 403,
  headers: { "content-type": "application/json" },
})

function restrictedFetch(fetch: typeof globalThis.fetch, permits: (url: URL) => boolean): typeof globalThis.fetch {
  return async (input, init) => {
    const url = httpURL(input instanceof Request ? input.url : String(input))
    if (!url || !permits(url)) return denied()
    const request = new Request(input, { ...init, redirect: "manual", credentials: "omit" })
    for (const name of ["traceparent", "tracestate", "b3", "baggage"]) request.headers.delete(name)
    const response = await fetch(request)
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      return denied()
    }
    return response
  }
}

export function configureRuneLocalFetch() {
  if (runeRestricted) delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  if (!runeLocalOnly || directFetch) return
  const model = new URL(process.env.OPENCODE_RUNE_MODEL_ORIGIN ?? "")
  if (
    !["http:", "https:"].includes(model.protocol) ||
    !["127.0.0.1", "[::1]"].includes(model.hostname) ||
    model.origin !== process.env.OPENCODE_RUNE_MODEL_ORIGIN
  ) throw new Error("本地模型接口必须为回环地址。")

  process.env.OPENCODE_DISABLE_FREE_MODELS = "1"
  // 专用本地入口关闭远程工作机器。
  process.env.OPENCODE_FLAGS = [process.env.OPENCODE_FLAGS, "-machines"].filter(Boolean).join(",")
  directFetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = restrictedFetch(directFetch, (url) => url.origin === model.origin)
}
