import plugin from "@opencode/plugin"
import * as ui from "@opencode/ui"
import { firstAvailableFallback, isModelChoice, modelCatalogKey, modelKey, orderedAvailable, sanitizeModelChoices, type ModelChoice } from "./fallback-policy"
import { routeSessionModel } from "./session-routing"
import { consumeAutoFallbackEvent } from "./auto-fallback-policy"
import { runAutoFallbackRoute } from "./auto-fallback-runner"

type PanelState = {
  busy: boolean
  error: string
}

export default plugin.defineWindow((ctx) => {
  const sessions = ctx.GetService("Sessions")
  const models = ctx.GetService("Models")
  const server = ctx.GetService("Server")
  const store = ctx.GetService("Store")
  const toast = ctx.GetService("Toast")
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

  const stateFor = (sessionId: string): PanelState => {
    const all = panelState.Get()
    if (typeof all !== "object" || all === null || Array.isArray(all)) {
      return { busy: false, error: "" }
    }
    const value = (all as Record<string, unknown>)[sessionId]
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return { busy: false, error: "" }
    }
    const state = value as Record<string, unknown>
    return {
      busy: state.busy === true,
      error: typeof state.error === "string" ? state.error : "",
    }
  }

  const updateState = (sessionId: string, patch: Partial<PanelState>) => {
    panelState.Set({
      ...(typeof panelState.Get() === "object" && panelState.Get() !== null && !Array.isArray(panelState.Get())
        ? panelState.Get() as Record<string, unknown>
        : {}),
      [sessionId]: { ...stateFor(sessionId), ...patch },
    })
  }

  const setFallbacks = (next: ModelChoice[]) => fallbackModels.Set(sanitizeModelChoices(next))

  server.OnEvent("session.execution.").Connect(async (event) => {
    const failure = consumeAutoFallbackEvent(event, executionGate)
    if (!failure) return
    if (!failure || autoFallback.Get(failure.sessionId) !== true) return
    const eventServerId = "serverId" in event && typeof event.serverId === "string" ? event.serverId : undefined
    const routed = sessions.Get(failure.sessionId, eventServerId)
    if (!routed) {
      updateState(failure.sessionId, { error: "No session found for the quota-limit event." })
      toast.Info("Quota limit reported", "No matching session is available to switch.")
      return
    }
    if (!server.IsLive() || !server.CanWrite()) {
      updateState(failure.sessionId, { error: "The server is offline or read-only." })
      toast.Error("Quota limit reported", "This server is offline or read-only; switch the model manually.")
      return
    }
    if (routed.busy || stateFor(failure.sessionId).busy) {
      updateState(failure.sessionId, { error: "Wait for the current session action to finish." })
      toast.Info("Quota limit reported", "The session is busy; switch the model manually.")
      return
    }
    const catalog = models.List().map((entry) => ({
      providerId: entry.providerId,
      modelId: entry.modelId,
      name: entry.name,
      providerName: entry.providerName,
    }))
    const current = routed.providerId && routed.modelId
      ? catalog.find((item) => item.providerId === routed.providerId && item.modelId === routed.modelId)
        ?? {
          providerId: routed.providerId,
          modelId: routed.modelId,
          name: routed.modelId,
          providerName: routed.providerId,
        }
      : undefined
    if (!current) {
      updateState(failure.sessionId, { error: "No current model is available for this session." })
      toast.Info("Quota limit reported", "No current model is available to switch from.")
      return
    }
    const target = firstAvailableFallback(getFallbacks(), catalog, current)
    if (!target || modelKey(target) === modelKey(current)) {
      toast.Info("Quota limit reported", "No available fallback model is configured.")
      updateState(failure.sessionId, { error: "No available fallback model is configured." })
      return
    }
    updateState(failure.sessionId, { busy: true, error: "" })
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
      updateState(failure.sessionId, { busy: false, error: "Quota limit reported, but the model switch failed. Try switching manually." })
      if (current && target && autoFallback.Get(failure.sessionId) === true) {
        toast.Error("Fallback switch failed", "Quota limit reported, but the model switch failed. Try switching manually.")
      }
      return
    }
    updateState(failure.sessionId, { busy: false, error: "" })
    toast.Success(`Switched to ${target.name}.`, "Submit a new run to continue.")
  })

  const switchModel = async (sessionId: string, target: ModelChoice, current: ModelChoice): Promise<boolean> => {
    if (stateFor(sessionId).busy || modelKey(current) === modelKey(target)) return false
    updateState(sessionId, { busy: true, error: "" })
    const result = await routeSessionModel(server, sessionId, target.providerId, target.modelId)
    if (!result.ok) {
      updateState(sessionId, { busy: false, error: result.message })
      return false
    }
    updateState(sessionId, { busy: false, error: "" })
    return true
  }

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
      const state = stateFor(sessionId)
      const entries = models.List()
      const available = entries.map((entry) => ({
        providerId: entry.providerId,
        modelId: entry.modelId,
        name: entry.name,
        providerName: entry.providerName,
      }))
      const catalogKey = modelCatalogKey(available)
      const current = session?.providerId && session.modelId
        ? available.find((item) => item.providerId === session.providerId && item.modelId === session.modelId)
          ?? {
            providerId: session.providerId,
            modelId: session.modelId,
            name: session.modelId,
            providerName: session.providerId,
          }
        : null
      const rawSaved = savedPrimary.Get(sessionId)
      if (rawSaved !== null && !isModelChoice(rawSaved)) savedPrimary.Set(sessionId, null)
      const saved = isModelChoice(rawSaved) ? rawSaved : null
      const configured = getFallbacks()
      const list = orderedAvailable(configured, available)
      const selected = firstAvailableFallback(configured, available, current)
      const canWrite = server.IsLive() && server.CanWrite()
      const isBusy = state.busy
      const primaryAvailable = saved && available.some((item) => modelKey(item) === modelKey(saved))
      const canSwitch = !!current && !!selected && modelKey(current) !== modelKey(selected) &&
        canWrite && !isBusy && !session?.busy
      const canReturn = !!current && !!saved && !!primaryAvailable &&
        modelKey(current) !== modelKey(saved) && canWrite && !isBusy && !session?.busy

      const addChoice = (value?: string) => {
        if (!value) return
        const choice = available.find((item) => modelKey(item) === value)
        const currentList = getFallbacks()
        if (!choice || currentList.some((item) => modelKey(item) === value)) return
        setFallbacks([...currentList, choice])
      }
      const move = (index: number, delta: number) => {
        const next = getFallbacks()
        const target = index + delta
        if (target < 0 || target >= next.length) return
        ;[next[index], next[target]] = [next[target], next[index]]
        setFallbacks(next)
      }
      const doSwitch = async () => {
        if (!current || !selected) return
        const switched = await switchModel(sessionId, selected, current)
        if (switched && !saved) savedPrimary.Set(sessionId, current)
      }
      const doReturn = async () => {
        if (!current || !saved || !primaryAvailable) return
        const switched = await switchModel(sessionId, saved, current)
        if (switched) savedPrimary.Set(sessionId, null)
      }

      const modelLabel = (model: ModelChoice) =>
        model.providerName ? `${model.providerName} · ${model.name}` : model.name
      const fallbackRows = configured.map((item, index) => {
        const isAvailable = available.some((candidate) => modelKey(candidate) === modelKey(item))
        return ui.row({ gap: 7, align: "center", fill: "surface-2", radius: 7, pad: 8 }, [
          ui.text(String(index + 1).padStart(2, "0"), { size: 11, color: "text-weaker", mono: true }),
          ui.col({ gap: 2, grow: 1, minW: 0 }, [
            ui.text(modelLabel(item), { size: 12, color: isAvailable ? "text-strong" : "text-weak", truncate: true }),
            ui.text(
              isAvailable ? `${item.providerId} / ${item.modelId}` : "Unavailable in this server’s catalog",
              { size: 10, color: "text-weaker", mono: isAvailable, truncate: true },
            ),
          ]),
          ui.iconButton({
            icon: "chevron-up",
            label: `Move ${item.name} up`,
            disabled: index === 0,
            onPress: () => move(index, -1),
          }),
          ui.iconButton({
            icon: "chevron-down",
            label: `Move ${item.name} down`,
            disabled: index === configured.length - 1,
            onPress: () => move(index, 1),
          }),
          ui.iconButton({
            icon: "x",
            label: `Remove ${item.name} from fallback list`,
            onPress: () => setFallbacks(getFallbacks().filter((entry) => modelKey(entry) !== modelKey(item))),
          }),
        ])
      })

      return view.Memo("fallback-panel", [
        fallbackModels.Version(),
        panelState.Version(),
        savedPrimary.Version(),
        autoFallback.Version(),
        session?.version ?? 0,
        catalogKey,
        server.IsLive(),
        server.CanWrite(),
      ].join(":"), () => ui.col({
        gap: 13,
        pad: 16,
        fill: "bg-base",
        scrollY: true,
        minW: 0,
      }, [
        ui.row({ gap: 10, align: "center" }, [
          ui.box({ w: 3, h: 26, radius: 2, fill: "accent" }),
          ui.col({ gap: 2, grow: 1 }, [
            ui.text("Fallback options", { size: 17, weight: "bold", color: "text-strong" }),
            ui.text("Manual switch or optional quota-error auto-switch", { size: 11, color: "text-weak" }),
          ]),
          ui.pill({ text: autoFallback.Get(sessionId) === true ? "AUTO ON" : "AUTO OFF", tone: "accent" }),
        ]),
        ui.divider({ color: "border-weak" }),
        ui.col({ gap: 6 }, [
          ui.text("ROUTED SESSION", { size: 10, weight: "bold", tracking: 0.8, color: "text-weaker" }),
          !session
            ? ui.text("No session is routed to this window.", { size: 12, color: "text-weak", wrap: true })
            : ui.col({ gap: 4, pad: 10, fill: "surface-1", border: "border-weak", radius: 8 }, [
                ui.text(session.title || "Untitled session", { size: 12, weight: "semibold", color: "text-strong", truncate: true }),
                ui.text(session.id, { size: 10, color: "text-weaker", mono: true, truncate: true, selectable: true }),
                ui.text(
                  current ? `Current · ${modelLabel(current)}` : "Current model · not set",
                  { size: 11, color: "text-base", wrap: true },
                ),
              ]),
        ]),
        ui.col({ gap: 5, pad: 10, fill: "surface-1", border: "border-weak", radius: 8 }, [
          ui.switch({
            label: "Auto-switch on quota limit",
            help: "Switches to the next available fallback only when OpenCode reports a quota limit. It won’t retry the failed prompt.",
            checked: autoFallback.Get(sessionId) === true,
            onChange: (event) => autoFallback.Set(sessionId, event.checked === true),
          }),
        ]),
        ui.col({ gap: 7, pad: 10, fill: "status-info-bg", radius: 8 }, [
          ui.row({ gap: 6, align: "center" }, [
            ui.icon("info", { size: 13, color: "status-info" }),
            ui.text("Quota status unavailable", { size: 11, weight: "semibold", color: "text-strong" }),
          ]),
          ui.text("This panel does not check provider limits. Choose a fallback manually when you need one.", {
            size: 11,
            color: "text-weak",
            wrap: true,
          }),
        ]),
        ui.col({ gap: 7 }, [
          ui.row({ gap: 6, align: "center" }, [
            ui.text("FALLBACK ORDER", { size: 10, weight: "bold", tracking: 0.8, color: "text-weaker" }),
            ui.spacer(),
            ui.text(`${configured.length} saved`, { size: 10, color: "text-weaker" }),
          ]),
          available.length === 0
            ? ui.text("No models are available in this server’s catalog.", { size: 12, color: "text-weak", wrap: true })
            : configured.length === 0
              ? ui.text("No fallback models yet. Add one from the model catalog below.", {
                  size: 11, color: "text-weak", wrap: true,
                })
              : ui.col({ gap: 5 }, fallbackRows),
          ui.select({
            value: "",
            placeholder: available.length ? "Add a model from the catalog…" : "Model catalog unavailable",
            options: available
              .filter((item) => !configured.some((existing) => modelKey(existing) === modelKey(item)))
              .map((item) => ({ value: modelKey(item), label: modelLabel(item) })),
            disabled: available.length === 0 || list.length >= available.length,
            onChange: (event) => addChoice(event.value),
          }),
        ]),
        ui.col({ gap: 7, pt: 2 }, [
          ui.button({
            text: selected ? `Switch session to ${selected.name}` : "Switch session to fallback",
            icon: "arrows-left-right",
            variant: "primary",
            size: "normal",
            disabled: !canSwitch,
            loading: isBusy,
            onPress: doSwitch,
          }),
          ui.button({
            text: saved ? `Return to saved primary · ${saved.name}` : "Return to saved primary",
            icon: "undo",
            variant: "neutral",
            size: "normal",
            disabled: !canReturn || isBusy,
            onPress: doReturn,
          }),
          ...(!canWrite
            ? [ui.text("Switching is disabled because this server is offline or read-only.", {
                size: 10, color: "text-weaker", wrap: true,
              })]
            : []),
          ...(session?.busy
            ? [ui.text("Wait for the current turn to finish before switching models.", {
                size: 10, color: "text-weaker", wrap: true,
              })]
            : []),
          ...(saved && !primaryAvailable
            ? [ui.text("The saved primary model is no longer in this server’s catalog.", {
                size: 10, color: "status-warning", wrap: true,
              })]
            : []),
          ...(state.error
            ? [ui.text(state.error, { size: 11, color: "status-danger", wrap: true, selectable: true })]
            : []),
          ui.text(
            "Changes apply only to this routed session. The saved primary is kept per session.",
            { size: 10, color: "text-weaker", wrap: true },
          ),
        ]),
      ]))
    },
  })

})
