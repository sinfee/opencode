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

export function configureRuneLocalFetch() {
  if (!runeRestricted) return
  const model = runeLocalOnly ? new URL(process.env.OPENCODE_RUNE_MODEL_ORIGIN ?? "") : undefined
  if (
    model && (
    !["http:", "https:"].includes(model.protocol) ||
    !["127.0.0.1", "[::1]"].includes(model.hostname) ||
    model.origin !== process.env.OPENCODE_RUNE_MODEL_ORIGIN
    )
  ) throw new Error("本地模型接口必须为回环地址。")

  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  process.env.OPENCODE_DISABLE_FREE_MODELS = "1"
  const fetch = globalThis.fetch.bind(globalThis)
  const denied = () => new Response(JSON.stringify({ error: { message: "Rune 联网限制已拒绝该 HTTP 请求。" } }), {
    status: 403,
    headers: { "content-type": "application/json" },
  })
  globalThis.fetch = (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.username || url.password || !["http:", "https:"].includes(url.protocol) ||
        (model ? url.origin !== model.origin : !privateAddress(url.hostname))) {
      return denied()
    }
    const request = new Request(input, { ...init, redirect: "manual", credentials: "omit" })
    for (const name of ["traceparent", "tracestate", "b3", "baggage"]) request.headers.delete(name)
    const response = await fetch(request)
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      return denied()
    }
    return response
  }) as typeof globalThis.fetch
}
