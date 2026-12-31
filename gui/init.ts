import plugin from "@opencode/plugin"
import * as ui from "@opencode/ui"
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

type PanelState = {
  busy: boolean
  error: string
}

export default plugin.defineWindow((ctx) => {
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
    panelState.Set({
      ...(typeof panelState.Get() === "object" && panelState.Get() !== null && !Array.isArray(panelState.Get())
        ? panelState.Get() as Record<string, unknown>
        : {}),
      [sessionStateKey(serverId, sessionId)]: { ...stateFor(serverId, sessionId), ...patch },
    })
  }

  const setFallbacks = (next: ModelChoice[]) => fallbackModels.Set(sanitizeModelChoices(next))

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
      updateState(stateServerId, failure.sessionId, { busy: false, error: "Quota limit reported, but the model switch failed. Try switching manually." })
      if (current && target && autoFallback.Get(failure.sessionId) === true) {
        toast.Error("Fallback switch failed", "Quota limit reported, but the model switch failed. Try switching manually.")
      }
      return
    }
    updateState(stateServerId, failure.sessionId, { busy: false, error: "" })
    toast.Success(`Switched to ${target.name}.`, "Submit a new run to continue.")
  })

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
      const readiness = autoFallbackReadiness({
        enabled: autoFallback.Get(sessionId) === true,
        canWrite,
        busy: isBusy || !!session?.busy,
        hasCurrentModel: !!current,
        hasAvailableFallback: !!selected,
      })
      const readinessBadge = ({
        "server-unavailable": { text: "Offline", variant: "warning" },
        "session-busy": { text: "Busy", variant: "neutral" },
        off: { text: "Off", variant: "subtle" },
        "missing-current-model": { text: "No model", variant: "warning" },
        "no-available-fallback": { text: "Needs fallback", variant: "warning" },
        ready: { text: "Ready", variant: "success" },
      } as const)[readiness]
      const readinessHelp = {
        "server-unavailable": "Server is offline or read-only.",
        "session-busy": "Waiting for the current turn to finish.",
        off: "Manual only. Enable to switch automatically on quota errors.",
        "missing-current-model": "Select a model for this session first.",
        "no-available-fallback": "Add an available fallback model below.",
        ready: `Next up: ${selected?.name}. Triggers only on supported quota errors.`,
      }[readiness]

      const modelLabel = (model: ModelChoice) =>
        model.providerName ? `${model.providerName} · ${model.name}` : model.name
      const providerLabel = (model: ModelChoice) => model.providerName || model.providerId

      const addChoice = (value?: string) => {
        if (!value) return
        const choice = available.find((item) => modelKey(item) === value)
        const currentList = getFallbacks()
        if (!choice || currentList.some((item) => modelKey(item) === value)) return
        setFallbacks([...currentList, choice])
      }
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
            label: modelLabel(item),
            description: `${item.providerId} / ${item.modelId}`,
          })),
        })
        if (value !== null) addChoice(value)
      }
      const move = (index: number, delta: number) => {
        const next = getFallbacks()
        const target = index + delta
        if (target < 0 || target >= next.length) return
        ;[next[index], next[target]] = [next[target], next[index]]
        setFallbacks(next)
      }
      const dropOn = (targetKey: string, event: ui.Event) => {
        if (!event.data || event.data === targetKey) return
        setFallbacks(reorderModelChoices(getFallbacks(), event.data, targetKey, event.placement ?? "before"))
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

      const isOnFallback = !!saved && (!current || modelKey(current) !== modelKey(saved))
      const sessionBadge = !canWrite
        ? { text: "Offline", variant: "warning" as const }
        : isBusy || session?.busy
          ? { text: "Busy", variant: "neutral" as const }
          : isOnFallback
            ? { text: "Fallback", variant: "accent" as const }
            : session
              ? { text: "Active", variant: "success" as const }
              : null

      const fallbackRows = configured.flatMap((item, index) => {
        const key = modelKey(item)
        const isAvailable = available.some((candidate) => modelKey(candidate) === key)
        const isNext = !!selected && !!current && key === modelKey(selected)
        const isCurrent = !!current && key === modelKey(current)
        const row = ui.dropZone({
          key: `drop:${key}`,
          group: "fallback-order",
          onDrop: (event) => dropOn(key, event),
        }, [
          ui.dragItem({
            group: "fallback-order",
            data: key,
            label: item.name,
            disabled: configured.length <= 1,
            cursor: configured.length > 1 ? "grab" : "default",
          }, [
            ui.row({
              gap: 6,
              align: "center",
              px: 8,
              py: 7,
              fill: isNext ? "accent-subtle" : undefined,
              hover: "surface-hover",
              minW: 0,
            }, [
              ui.text(String(index + 1), {
                w: 14,
                size: 11,
                weight: isNext ? "semibold" : "regular",
                color: isNext ? "accent" : "text-weaker",
                mono: true,
                tabular: true,
                textAlign: "center",
              }),
              ui.col({ gap: 1, grow: 1, minW: 0 }, [
                ui.row({ gap: 5, align: "center", minW: 0 }, [
                  ui.text(item.name, {
                    size: 12,
                    weight: isNext ? "semibold" : "medium",
                    color: isAvailable ? "text-strong" : "text-weak",
                    truncate: true,
                  }),
                  isNext
                    ? ui.badge({ text: "Next", variant: "accent" })
                    : isCurrent
                      ? ui.badge({ text: "Current", variant: "subtle" })
                      : null,
                ]),
                ui.text(
                  isAvailable ? providerLabel(item) : "Unavailable on this server",
                  {
                    size: 10,
                    color: isAvailable ? "text-weaker" : "status-warning",
                    truncate: true,
                  },
                ),
              ]),
              ui.row({ gap: 1, align: "center" }, [
                ui.iconButton({
                  icon: "chevron-up",
                  size: "small",
                  label: `Move ${item.name} up`,
                  help: "Move up",
                  disabled: index === 0,
                  onPress: () => move(index, -1),
                }),
                ui.iconButton({
                  icon: "chevron-down",
                  size: "small",
                  label: `Move ${item.name} down`,
                  help: "Move down",
                  disabled: index === configured.length - 1,
                  onPress: () => move(index, 1),
                }),
                ui.iconButton({
                  icon: "close-small",
                  size: "small",
                  label: `Remove ${item.name} from fallback list`,
                  help: "Remove",
                  onPress: () => setFallbacks(getFallbacks().filter((entry) => modelKey(entry) !== key)),
                }),
              ]),
            ]),
          ]),
        ])
        return index === 0 ? [row] : [ui.divider(), row]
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
        h: "full",
        fill: "bg-base",
        minW: 0,
      }, [
        ui.col({
          grow: 1,
          scrollY: true,
          gap: 12,
          pad: 12,
          minW: 0,
        }, [
          // Active routing card
          ui.col({
            gap: 8,
            pad: 10,
            fill: "surface-1",
            border: "border-weak",
            radius: 10,
            minW: 0,
          }, [
            ui.row({ gap: 6, align: "center", minW: 0 }, [
              ui.icon("models", { size: 13, color: "icon-weak" }),
              ui.text(session ? (session.title || "Untitled session") : "No routed session", {
                size: 11,
                weight: "medium",
                color: "text-weak",
                truncate: true,
                help: session ? `Session ID: ${session.id}` : undefined,
              }),
              ui.spacer(),
              sessionBadge ? ui.badge(sessionBadge) : null,
            ]),
            !session
              ? ui.text("Open or focus a session to manage model fallback.", {
                  size: 12,
                  color: "text-weak",
                  wrap: true,
                })
              : ui.col({ gap: 2, minW: 0 }, [
                  ui.text(current ? current.name : "No model selected", {
                    size: 14,
                    weight: "semibold",
                    color: current ? "text-strong" : "text-weak",
                    truncate: true,
                  }),
                  current
                    ? ui.text(providerLabel(current), {
                        size: 11,
                        color: "text-weaker",
                        truncate: true,
                      })
                    : null,
                ]),
            ...(saved || (session && selected)
              ? [
                  ui.divider(),
                  ...(saved
                    ? [
                        ui.row({ gap: 6, align: "center", minW: 0 }, [
                          ui.col({ gap: 1, grow: 1, minW: 0 }, [
                            ui.text("Saved primary", { size: 10, color: "text-weaker" }),
                            ui.text(saved.name, {
                              size: 11,
                              weight: "medium",
                              color: primaryAvailable ? "text-base" : "status-warning",
                              truncate: true,
                            }),
                          ]),
                          ui.button({
                            text: "Restore",
                            icon: "outline-undo",
                            variant: "neutral",
                            size: "small",
                            disabled: !canReturn || isBusy,
                            onPress: doReturn,
                          }),
                        ]),
                        ...(!primaryAvailable
                          ? [ui.text("Saved primary is no longer in this server’s catalog.", {
                              size: 10,
                              color: "status-warning",
                              wrap: true,
                            })]
                          : []),
                      ]
                    : [
                        ui.row({ gap: 6, align: "center", minW: 0 }, [
                          ui.text("Next fallback", { size: 10, color: "text-weaker" }),
                          ui.spacer(),
                          ui.text(selected!.name, {
                            size: 11,
                            weight: "medium",
                            color: "text-base",
                            truncate: true,
                          }),
                        ]),
                      ]),
                ]
              : []),
          ]),

          // Auto-switch card
          ui.col({
            gap: 5,
            px: 10,
            py: 9,
            fill: "surface-1",
            border: "border-weak",
            radius: 10,
            minW: 0,
          }, [
            ui.row({ gap: 8, align: "center", minW: 0 }, [
              ui.row({ gap: 6, align: "center", grow: 1, minW: 0 }, [
                ui.text("Auto-switch", { size: 12, weight: "medium", color: "text-strong", truncate: true }),
                ui.badge(readinessBadge),
              ]),
              ui.switch({
                label: "Auto-switch on quota limit",
                help: "Triggers only on supported OpenCode quota errors.",
                checked: autoFallback.Get(sessionId) === true,
                onChange: (event) => autoFallback.Set(sessionId, event.checked === true),
              }),
            ]),
            ui.text(readinessHelp, {
              size: 11,
              color: readiness === "ready" ? "text-weak" : "text-weaker",
              wrap: true,
            }),
          ]),

          // Fallback queue section
          ui.col({ gap: 6, minW: 0 }, [
            ui.row({ gap: 6, align: "center", px: 2 }, [
              ui.text("FALLBACK ORDER", {
                size: 10,
                weight: "semibold",
                tracking: 0.7,
                color: "text-weaker",
              }),
              ui.badge({ text: String(configured.length), variant: "subtle", mono: true }),
              ui.spacer(),
              ui.button({
                text: "Add",
                icon: "plus-small",
                variant: "neutral",
                size: "small",
                disabled: available.length === 0 || list.length >= available.length,
                onPress: addFallbackModel,
              }),
            ]),
            available.length === 0
              ? ui.col({
                  gap: 6,
                  pad: 14,
                  align: "center",
                  fill: "surface-1",
                  border: "border-weak",
                  radius: 10,
                }, [
                  ui.icon("server", { size: 18, color: "icon-weak" }),
                  ui.text("No catalog models", { size: 12, weight: "medium", color: "text-strong" }),
                  ui.text("Connect a provider or check the server connection.", {
                    size: 11,
                    color: "text-weak",
                    textAlign: "center",
                    wrap: true,
                  }),
                ])
              : configured.length === 0
                ? ui.col({
                    gap: 8,
                    pad: 14,
                    align: "center",
                    fill: "surface-1",
                    border: "border-weak",
                    radius: 10,
                  }, [
                    ui.icon("models", { size: 18, color: "icon-weak" }),
                    ui.col({ gap: 2, align: "center" }, [
                      ui.text("No fallback models yet", { size: 12, weight: "medium", color: "text-strong" }),
                      ui.text("Add backup models in the order you want to try them.", {
                        size: 11,
                        color: "text-weak",
                        textAlign: "center",
                        wrap: true,
                      }),
                    ]),
                    ui.button({
                      text: "Add fallback model",
                      icon: "plus-small",
                      variant: "neutral",
                      size: "small",
                      onPress: addFallbackModel,
                    }),
                  ])
                : ui.col({
                    fill: "surface-1",
                    border: "border-weak",
                    radius: 10,
                    clip: true,
                    minW: 0,
                  }, fallbackRows),
          ]),

          // Quiet disclosure note
          ui.row({ gap: 6, align: "start", px: 2 }, [
            ui.icon("info", { size: 12, color: "icon-weaker", mt: 2 }),
            ui.text("Quota usage isn’t monitored. After switching, submit a new prompt—failed turns aren’t retried.", {
              size: 10,
              color: "text-weaker",
              wrap: true,
            }),
          ]),
        ]),

        // Pinned action footer
        ui.divider(),
        ui.col({ gap: 6, pad: 12, fill: "bg-weak", minW: 0 }, [
          ...(state.error
            ? [
                ui.row({
                  gap: 6,
                  align: "start",
                  px: 8,
                  py: 6,
                  fill: "status-danger-bg",
                  radius: 8,
                }, [
                  ui.icon("circle-exclamation", { size: 13, color: "status-danger", mt: 1 }),
                  ui.text(state.error, {
                    size: 11,
                    color: "status-danger-strong",
                    wrap: true,
                    selectable: true,
                  }),
                ]),
              ]
            : []),
          ...(!canWrite
            ? [ui.text("Switching is disabled while the server is offline or read-only.", {
                size: 10,
                color: "status-warning",
                wrap: true,
              })]
            : session?.busy
              ? [ui.text("Wait for the current turn to finish before switching.", {
                  size: 10,
                  color: "text-weaker",
                  wrap: true,
                })]
              : []),
          ui.button({
            w: "full",
            text: selected ? `Switch to ${selected.name}` : "No fallback available",
            icon: "arrows-left-right",
            variant: "primary",
            size: "normal",
            disabled: !canSwitch,
            loading: isBusy,
            onPress: doSwitch,
          }),
          ui.text("Applies to this session only", {
            size: 10,
            color: "text-weaker",
            textAlign: "center",
          }),
        ]),
      ]))
    },
  })

})
