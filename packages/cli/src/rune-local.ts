// 本地模型模式的 HTTP 请求只到启动时指定的回环模型接口。
export const runeLocalOnly = process.env.OPENCODE_RUNE_LOCAL_ONLY === "1"

export function configureRuneLocalFetch() {
  if (!runeLocalOnly) return
  const model = new URL(process.env.OPENCODE_RUNE_MODEL_ORIGIN ?? "")
  if (
    !["http:", "https:"].includes(model.protocol) ||
    !["127.0.0.1", "[::1]"].includes(model.hostname) ||
    model.origin !== process.env.OPENCODE_RUNE_MODEL_ORIGIN
  ) throw new Error("本地模型接口必须为回环地址。")

  const fetch = globalThis.fetch.bind(globalThis)
  const denied = () => new Response(JSON.stringify({ error: { message: "本地模型模式已拒绝该 HTTP 请求。" } }), {
    status: 403,
    headers: { "content-type": "application/json" },
  })
  globalThis.fetch = (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.origin !== model.origin || url.username || url.password) {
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
