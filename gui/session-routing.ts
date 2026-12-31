export type RoutingServer = {
  RequestAsync(
    method: "POST",
    path: string,
    body: { model: { providerID: string; id: string } },
    options?: { server: string },
  ): Promise<{ ok: boolean; status: number }>
}

export type RouteModelResult =
  | { ok: true }
  | { ok: false; message: string }

export async function routeSessionModel(
  server: RoutingServer,
  sessionId: string,
  providerId: string,
  modelId: string,
  serverId?: string,
): Promise<RouteModelResult> {
  if (!sessionId.trim() || !providerId.trim() || !modelId.trim()) {
    return { ok: false, message: "Invalid session or model selection." }
  }
  try {
    const path = `/api/session/${encodeURIComponent(sessionId)}/model`
    const body = { model: { providerID: providerId, id: modelId } }
    const response = serverId === undefined
      ? await server.RequestAsync("POST", path, body)
      : await server.RequestAsync("POST", path, body, { server: serverId })
    if (response.ok) return { ok: true }
    const status = Number.isInteger(response.status) ? response.status : 0
    return { ok: false, message: `Unable to switch model (HTTP ${status}).` }
  } catch {
    return { ok: false, message: "Unable to switch model. Check the server connection and try again." }
  }
}
