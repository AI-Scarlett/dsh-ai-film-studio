import { callGateway, presentResult, toolCatalog } from "./gateway-client.mjs"

export const name = "dsh-ai-film-studio"
export const inject = ["tools"]

export function apply(ctx, config = {}) {
  const baseUrl = config.gatewayBaseUrl || "http://127.0.0.1:8780"
  const token = process.env.FILM_STUDIO_API_TOKEN || ""
  const timeoutMs = Number(config.requestTimeoutMs || 15000)
  const tools = toolCatalog()
  if (ctx.tools && typeof ctx.tools.register === "function") {
    for (const tool of tools) {
      ctx.tools.register({
        name: tool.name,
        description: `Call the local Film Integration Gateway: ${tool.method} ${tool.path}`,
        parameters: { type: "object", additionalProperties: true },
        async execute(args = {}) {
          const result = await callGateway({
            baseUrl,
            token,
            method: tool.method,
            path: tool.path,
            args,
            body: tool.method === "GET" ? undefined : args.body || args,
            timeoutMs,
          })
          return { ...result, output: { render: presentResult(result).render } }
        },
      })
    }
  }
  ctx.logger?.info?.("dsh-ai-film-studio ready; gateway calls stay on localhost")
  return { name, tools: tools.map((tool) => tool.name) }
}
