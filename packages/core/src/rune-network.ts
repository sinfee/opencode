import { isIP } from "node:net"

export const runeLocalOnly = process.env.OPENCODE_RUNE_LOCAL_ONLY === "1"
export const runeRestricted = runeLocalOnly || process.env.OPENCODE_RUNE_RESTRICT_NETWORK === "1"

function privateAddress(hostname: string) {
  const address = hostname.replace(/^\[|\]$/g, "")
  if (isIP(address) === 6) return address === "::1" || /^f[cd][\da-f]{2}:/i.test(address)
  if (isIP(address) !== 4) return false
  const [first, second] = address.split(".").map(Number)
  return first === 10 || first === 127 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
}

function httpURL(value: string) {
  const url = URL.parse(value)
  return url && !url.username && !url.password && (url.protocol === "http:" || url.protocol === "https:") ? url : undefined
}

const allowedAPIOrigins = new Set(
  (process.env.OPENCODE_RUNE_ALLOWED_API_ORIGINS ?? "").split(",").flatMap((entry) => {
    const value = entry.trim()
    if (!value) return []
    const url = httpURL(value.includes("://") ? value : `https://${value}`)
    if (!url || url.hostname.includes("*") || isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
        url.pathname !== "/" || url.search || url.hash) return []
    return [url.origin]
  }),
)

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

// 仅给选定模型的 HTTP 调用授权。后台 HTTP 客户端继续使用全局限制。
export function runeModelFetch(baseURL: string | undefined) {
  if (!directFetch || runeLocalOnly || !baseURL) return
  const base = httpURL(baseURL)
  if (!base || !allowedAPIOrigins.has(base.origin)) return
  const path = base.pathname.replace(/\/+$/, "")
  return restrictedFetch(directFetch, (url) =>
    url.origin === base.origin && (url.pathname === path || url.pathname.startsWith(path + "/")),
  )
}

export function configureRuneLocalFetch() {
  if (!runeRestricted || directFetch) return
  const model = runeLocalOnly ? new URL(process.env.OPENCODE_RUNE_MODEL_ORIGIN ?? "") : undefined
  if (model && (
    !["http:", "https:"].includes(model.protocol) ||
    !["127.0.0.1", "[::1]"].includes(model.hostname) ||
    model.origin !== process.env.OPENCODE_RUNE_MODEL_ORIGIN
  )) throw new Error("本地模型接口必须为回环地址。")

  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  process.env.OPENCODE_DISABLE_FREE_MODELS = "1"
  // 远程工作机器使用独立通道，不属于模型 API 域名的授权范围。
  process.env.OPENCODE_FLAGS = [process.env.OPENCODE_FLAGS, "-machines"].filter(Boolean).join(",")
  directFetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = restrictedFetch(directFetch, (url) => model ? url.origin === model.origin : privateAddress(url.hostname))
}
