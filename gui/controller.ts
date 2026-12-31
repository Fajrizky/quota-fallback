import {
  autoFallbackReadiness,
  firstAvailableFallback,
  isModelChoice,
  modelCatalogKey,
  modelKey,
  orderedAvailable,
  reorderModelChoices,
  sanitizeModelChoices,
  sessionStateKey,
  type ModelChoice,
} from "./fallback-policy"
import { routeSessionModel } from "./session-routing"
import { consumeAutoFallbackEvent } from "./auto-fallback-policy"
import { runAutoFallbackRoute } from "./auto-fallback-runner"
import { modelDisplayLabel, renderFallbackPanel, type UiKit } from "./panel-view"

type PanelState = {
  busy: boolean
  error: string
}

export function setupFallbackPlugin(ctx: WindowContext, ui: UiKit): void {
  const sessions = ctx.GetService("Sessions")
  const servers = ctx.GetService("Servers")
  const models = ctx.GetService("Models")
  const server = ctx.GetService("Server")
  const store = ctx.GetService("Store")
  const toast = ctx.GetService("Toast")
  const dialog = ctx.GetService("Dialog")

  const fallbackModels = store.Value<unknown>("fallback-models", [])
  const savedPrimary = store.SessionValue<unknown>("saved-primary", null)
  const autoFallback = store.SessionValue<boolean>("auto-fallback-on-quota", false)
  const executionGate = store.Memory<Record<string, boolean>>("auto-fallback-execution-gate", {})
  const panelState = store.Memory<unknown>("panel-state", {})

  const getFallbacks = () => sanitizeModelChoices(fallbackModels.Get())
  const initialFallbacks = getFallbacks()
  if (JSON.stringify(fallbackModels.Get()) !== JSON.stringify(initialFallbacks)) {
    fallbackModels.Set(initialFallbacks)
  }

  const stateFor = (serverId: string | null, sessionId: string): PanelState => {
    const all = panelState.Get()
    if (typeof all !== "object" || all === null || Array.isArray(all)) {
      return { busy: false, error: "" }
    }
    const value = (all as Record<string, unknown>)[sessionStateKey(serverId, sessionId)]
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { busy: false, error: "" }
    }
    const state = value as Record<string, unknown>
    return {
      busy: state.busy === true,
      error: typeof state.error === "string" ? state.error : "",
    }
  }

  const updateState = (serverId: string | null, sessionId: string, patch: Partial<PanelState>) => {
    const prev = panelState.Get()
    panelState.Set({
      ...(typeof prev === "object" && prev !== null && !Array.isArray(prev)
        ? prev as Record<string, unknown>
        : {}),
      [sessionStateKey(serverId, sessionId)]: { ...stateFor(serverId, sessionId), ...patch },
    })
  }

  const setFallbacks = (next: ModelChoice[]) => fallbackModels.Set(sanitizeModelChoices(next))

  const readCatalog = (): ModelChoice[] =>
    models.List().map((entry) => ({
      providerId: entry.providerId,
      modelId: entry.modelId,
      name: entry.name,
      providerName: entry.providerName,
    }))

  const resolveCurrentModel = (
    session: { providerId?: string | null; modelId?: string | null } | null | undefined,
    catalog: readonly ModelChoice[],
  ): ModelChoice | null => {
    if (!session?.providerId || !session.modelId) return null
    return catalog.find((item) => item.providerId === session.providerId && item.modelId === session.modelId)
      ?? {
        providerId: session.providerId,
        modelId: session.modelId,
        name: session.modelId,
        providerName: session.providerId,
      }
  }

  const switchModel = async (sessionId: string, target: ModelChoice, current: ModelChoice): Promise<boolean> => {
    const serverId = servers.Current()
    if (stateFor(serverId, sessionId).busy || modelKey(current) === modelKey(target)) return false
    updateState(serverId, sessionId, { busy: true, error: "" })
    const result = await routeSessionModel(server, sessionId, target.providerId, target.modelId)
    if (!result.ok) {
      updateState(serverId, sessionId, { busy: false, error: result.message })
      return false
    }
    updateState(serverId, sessionId, { busy: false, error: "" })
    return true
  }

  server.OnEvent("session.execution.").Connect(async (event) => {
    const failure = consumeAutoFallbackEvent(event, executionGate)
    if (!failure || autoFallback.Get(failure.sessionId) !== true) return
    const eventServerId = "serverId" in event && typeof event.serverId === "string" ? event.serverId : undefined
    const stateServerId = eventServerId ?? servers.Current()
    const routed = sessions.Get(failure.sessionId, eventServerId)
    if (!routed) {
      updateState(stateServerId, failure.sessionId, { error: "No session found for the quota-limit event." })
      toast.Info("Quota limit reported", "No matching session is available to switch.")
      return
    }
    if (!server.IsLive() || !server.CanWrite()) {
      updateState(stateServerId, failure.sessionId, { error: "The server is offline or read-only." })
      toast.Error("Quota limit reported", "This server is offline or read-only; switch the model manually.")
      return
    }
    if (routed.busy || stateFor(stateServerId, failure.sessionId).busy) {
      updateState(stateServerId, failure.sessionId, { error: "Wait for the current session action to finish." })
      toast.Info("Quota limit reported", "The session is busy; switch the model manually.")
      return
    }
    const catalog = readCatalog()
    const current = resolveCurrentModel(routed, catalog)
    if (!current) {
      updateState(stateServerId, failure.sessionId, { error: "No current model is available for this session." })
      toast.Info("Quota limit reported", "No current model is available to switch from.")
      return
    }
    const target = firstAvailableFallback(getFallbacks(), catalog, current)
    if (!target || modelKey(target) === modelKey(current)) {
      toast.Info("Quota limit reported", "No available fallback model is configured.")
      updateState(stateServerId, failure.sessionId, { error: "No available fallback model is configured." })
      return
    }
    updateState(stateServerId, failure.sessionId, { busy: true, error: "" })
    const routedSuccessfully = await runAutoFallbackRoute(
      failure,
      autoFallback.Get(failure.sessionId) === true,
      current,
      target,
      savedPrimary.Get(failure.sessionId),
      async (sessionId, model) => (await routeSessionModel(server, sessionId, model.providerId, model.modelId, eventServerId)).ok,
      (sessionId, primary) => savedPrimary.Set(sessionId, primary),
    )
    if (!routedSuccessfully) {
      updateState(stateServerId, failure.sessionId, {
        busy: false,
        error: "Quota limit reported, but the model switch failed. Try switching manually.",
      })
      if (autoFallback.Get(failure.sessionId) === true) {
        toast.Error("Fallback switch failed", "Quota limit reported, but the model switch failed. Try switching manually.")
      }
      return
    }
    updateState(stateServerId, failure.sessionId, { busy: false, error: "" })
    toast.Success(`Switched to ${target.name}.`, "Submit a new run to continue.")
  })

  ctx.AddPanel({
    id: "fallback",
    title: "Fallback options",
    description: "Switch manually or enable auto-switch after quota errors",
    icon: "arrows-left-right",
    width: 344,
    mobile: { title: "Fallback", order: 30, kind: "drawer", icon: "arrows-left-right" },
    render: (view, props) => {
      const session = sessions.Routed()
      const sessionId = props.sessionId
      const state = stateFor(servers.Current(), sessionId)
      const available = readCatalog()
      const catalogKey = modelCatalogKey(available)
      const current = resolveCurrentModel(session, available)
      const rawSaved = savedPrimary.Get(sessionId)
      if (rawSaved !== null && !isModelChoice(rawSaved)) savedPrimary.Set(sessionId, null)
      const saved = isModelChoice(rawSaved) ? rawSaved : null
      const configured = getFallbacks()
      const list = orderedAvailable(configured, available)
      const selected = firstAvailableFallback(configured, available, current)
      const canWrite = server.IsLive() && server.CanWrite()
      const isBusy = state.busy
      const primaryAvailable = !!saved && available.some((item) => modelKey(item) === modelKey(saved))
      const canSwitch = !!current && !!selected && modelKey(current) !== modelKey(selected) &&
        canWrite && !isBusy && !session?.busy
      const canReturn = !!current && !!saved && primaryAvailable &&
        modelKey(current) !== modelKey(saved) && canWrite && !isBusy && !session?.busy
      const autoEnabled = autoFallback.Get(sessionId) === true
      const readiness = autoFallbackReadiness({
        enabled: autoEnabled,
        canWrite,
        busy: isBusy || !!session?.busy,
        hasCurrentModel: !!current,
        hasAvailableFallback: !!selected,
      })

      const addFallbackModel = async () => {
        const choices = available.filter((item) =>
          !getFallbacks().some((existing) => modelKey(existing) === modelKey(item)),
        )
        if (choices.length === 0) return
        const value = await dialog.SelectAsync({
          title: "Add fallback model",
          body: "Search the server catalog and choose a model to append to the fallback order.",
          placeholder: "Search models…",
          options: choices.map((item) => ({
            value: modelKey(item),
            label: modelDisplayLabel(item),
            description: `${item.providerId} / ${item.modelId}`,
          })),
        })
        if (value === null) return
        const choice = available.find((item) => modelKey(item) === value)
        const currentList = getFallbacks()
        if (!choice || currentList.some((item) => modelKey(item) === value)) return
        setFallbacks([...currentList, choice])
      }

      const switchToTarget = async (target: ModelChoice) => {
        if (!current) return
        const switched = await switchModel(sessionId, target, current)
        if (switched && !saved) savedPrimary.Set(sessionId, current)
      }

      const doReturn = async () => {
        if (!current || !saved || !primaryAvailable) return
        const switched = await switchModel(sessionId, saved, current)
        if (switched) savedPrimary.Set(sessionId, null)
      }

      return view.Memo("fallback-panel", [
        fallbackModels.Version(),
        panelState.Version(),
        savedPrimary.Version(),
        autoFallback.Version(),
        session?.version ?? 0,
        catalogKey,
        server.IsLive(),
        server.CanWrite(),
      ].join(":"), () => renderFallbackPanel(ui, {
        session,
        current,
        saved,
        primaryAvailable,
        configured,
        available,
        availableConfiguredCount: list.length,
        selected,
        canWrite,
        isBusy,
        canSwitch,
        canReturn,
        autoEnabled,
        readiness,
        error: state.error,
      }, {
        onToggleAuto: (enabled) => autoFallback.Set(sessionId, enabled),
        onAddFallback: addFallbackModel,
        onMove: (index, delta) => {
          const next = getFallbacks()
          const target = index + delta
          if (target < 0 || target >= next.length) return
          ;[next[index], next[target]] = [next[target], next[index]]
          setFallbacks(next)
        },
        onDrop: (targetKey, event) => {
          if (!event.data || event.data === targetKey) return
          setFallbacks(reorderModelChoices(getFallbacks(), event.data, targetKey, event.placement ?? "before"))
        },
        onRemove: (key) => setFallbacks(getFallbacks().filter((entry) => modelKey(entry) !== key)),
        onSwitchNext: () => {
          if (selected) return switchToTarget(selected)
        },
        onSwitchTo: (target) => switchToTarget(target),
        onRestorePrimary: doReturn,
      }))
    },
  })
}
