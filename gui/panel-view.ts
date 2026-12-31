import type * as uiType from "@opencode/ui"
import { modelKey, type AutoFallbackReadiness, type ModelChoice } from "./fallback-policy"

export type UiKit = typeof uiType

export type PanelRenderModel = {
  session: { id: string; title?: string; busy?: boolean } | null | undefined
  current: ModelChoice | null
  saved: ModelChoice | null
  primaryAvailable: boolean
  configured: ModelChoice[]
  available: ModelChoice[]
  availableConfiguredCount: number
  selected: ModelChoice | undefined
  canWrite: boolean
  isBusy: boolean
  canSwitch: boolean
  canReturn: boolean
  autoEnabled: boolean
  readiness: AutoFallbackReadiness
  error: string
}

export type PanelActions = {
  onToggleAuto: (enabled: boolean) => void
  onAddFallback: () => void
  onMove: (index: number, delta: number) => void
  onDrop: (targetKey: string, event: uiType.Event) => void
  onRemove: (key: string) => void
  onSwitchNext: () => void
  onSwitchTo: (target: ModelChoice) => void
  onRestorePrimary: () => void
}

export function modelDisplayLabel(model: ModelChoice): string {
  return model.providerName ? `${model.providerName} · ${model.name}` : model.name
}

function providerLabel(model: ModelChoice): string {
  return model.providerName || model.providerId
}

function readinessMeta(readiness: AutoFallbackReadiness, selected: ModelChoice | undefined) {
  const badge = ({
    "server-unavailable": { text: "Offline", variant: "warning" },
    "session-busy": { text: "Busy", variant: "neutral" },
    off: { text: "Off", variant: "subtle" },
    "missing-current-model": { text: "No model", variant: "warning" },
    "no-available-fallback": { text: "Needs fallback", variant: "warning" },
    ready: { text: "Ready", variant: "success" },
  } as const)[readiness]

  const help = {
    "server-unavailable": "Server is offline or read-only.",
    "session-busy": "Waiting for the current turn to finish.",
    off: "Manual only. Enable to switch automatically on quota errors.",
    "missing-current-model": "Select a model for this session first.",
    "no-available-fallback": "Add an available fallback model below.",
    ready: `Next up: ${selected?.name}. Triggers only on supported quota errors.`,
  }[readiness]

  return { badge, help }
}

function renderActiveRoutingCard(ui: UiKit, model: PanelRenderModel, actions: PanelActions): UiNode {
  const { session, current, saved, primaryAvailable, selected, canWrite, isBusy, canReturn } = model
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

  return ui.col({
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
                    onPress: actions.onRestorePrimary,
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
  ])
}

function renderAutoSwitchCard(ui: UiKit, model: PanelRenderModel, actions: PanelActions): UiNode {
  const { badge, help } = readinessMeta(model.readiness, model.selected)
  return ui.col({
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
        ui.badge(badge),
      ]),
      ui.switch({
        label: "Auto-switch on quota limit",
        help: "Triggers only on supported OpenCode quota errors.",
        checked: model.autoEnabled,
        onChange: (event) => actions.onToggleAuto(event.checked === true),
      }),
    ]),
    ui.text(help, {
      size: 11,
      color: model.readiness === "ready" ? "text-weak" : "text-weaker",
      wrap: true,
    }),
  ])
}

function renderFallbackQueue(ui: UiKit, model: PanelRenderModel, actions: PanelActions): UiNode {
  const { configured, available, availableConfiguredCount, current, selected, canWrite, isBusy, session } = model
  const canDirectSwitch = !!current && canWrite && !isBusy && !session?.busy

  const fallbackRows = configured.flatMap((item, index) => {
    const key = modelKey(item)
    const isAvailable = available.some((candidate) => modelKey(candidate) === key)
    const isNext = !!selected && !!current && key === modelKey(selected)
    const isCurrent = !!current && key === modelKey(current)
    const row = ui.dropZone({
      key: `drop:${key}`,
      group: "fallback-order",
      onDrop: (event) => actions.onDrop(key, event),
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
            ...(isAvailable && !isCurrent
              ? [
                  ui.iconButton({
                    icon: "arrow-right",
                    size: "small",
                    label: `Switch directly to ${item.name}`,
                    help: `Switch to ${item.name}`,
                    disabled: !canDirectSwitch,
                    onPress: () => actions.onSwitchTo(item),
                  }),
                ]
              : []),
            ui.iconButton({
              icon: "chevron-up",
              size: "small",
              label: `Move ${item.name} up`,
              help: "Move up",
              disabled: index === 0,
              onPress: () => actions.onMove(index, -1),
            }),
            ui.iconButton({
              icon: "chevron-down",
              size: "small",
              label: `Move ${item.name} down`,
              help: "Move down",
              disabled: index === configured.length - 1,
              onPress: () => actions.onMove(index, 1),
            }),
            ui.iconButton({
              icon: "close-small",
              size: "small",
              label: `Remove ${item.name} from fallback list`,
              help: "Remove",
              onPress: () => actions.onRemove(key),
            }),
          ]),
        ]),
      ]),
    ])
    return index === 0 ? [row] : [ui.divider(), row]
  })

  return ui.col({ gap: 6, minW: 0 }, [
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
        disabled: available.length === 0 || availableConfiguredCount >= available.length,
        onPress: actions.onAddFallback,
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
              onPress: actions.onAddFallback,
            }),
          ])
        : ui.col({
            fill: "surface-1",
            border: "border-weak",
            radius: 10,
            clip: true,
            minW: 0,
          }, fallbackRows),
  ])
}

function renderFooter(ui: UiKit, model: PanelRenderModel, actions: PanelActions): UiNode {
  return ui.col({ gap: 6, pad: 12, fill: "bg-weak", minW: 0 }, [
    ...(model.error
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
            ui.text(model.error, {
              size: 11,
              color: "status-danger-strong",
              wrap: true,
              selectable: true,
            }),
          ]),
        ]
      : []),
    ...(!model.canWrite
      ? [ui.text("Switching is disabled while the server is offline or read-only.", {
          size: 10,
          color: "status-warning",
          wrap: true,
        })]
      : model.session?.busy
        ? [ui.text("Wait for the current turn to finish before switching.", {
            size: 10,
            color: "text-weaker",
            wrap: true,
          })]
        : []),
    ui.button({
      w: "full",
      text: model.selected ? `Switch to ${model.selected.name}` : "No fallback available",
      icon: "arrows-left-right",
      variant: "primary",
      size: "normal",
      disabled: !model.canSwitch,
      loading: model.isBusy,
      onPress: actions.onSwitchNext,
    }),
    ui.text("Applies to this session only", {
      size: 10,
      color: "text-weaker",
      textAlign: "center",
    }),
  ])
}

export function renderFallbackPanel(ui: UiKit, model: PanelRenderModel, actions: PanelActions): UiNode {
  return ui.col({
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
      renderActiveRoutingCard(ui, model, actions),
      renderAutoSwitchCard(ui, model, actions),
      renderFallbackQueue(ui, model, actions),
      ui.row({ gap: 6, align: "start", px: 2 }, [
        ui.icon("info", { size: 12, color: "icon-weaker", mt: 2 }),
        ui.text("Quota usage isn’t monitored. After switching, submit a new prompt—failed turns aren’t retried.", {
          size: 10,
          color: "text-weaker",
          wrap: true,
        }),
      ]),
    ]),
    ui.divider(),
    renderFooter(ui, model, actions),
  ])
}
