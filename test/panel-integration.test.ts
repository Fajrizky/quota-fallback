import { describe, expect, test } from "bun:test"
import { setupFallbackPlugin } from "../gui/controller"
import { modelKey, type ModelChoice } from "../gui/fallback-policy"
import type { UiKit } from "../gui/panel-view"

type FakeNode = {
  kind: string
  props?: Record<string, unknown>
  text?: string | number
  icon?: string
  children?: FakeNode[]
}

function createFakeUi(): UiKit {
  const clean = (items?: unknown[]): FakeNode[] =>
    (items ?? []).filter((item): item is FakeNode => typeof item === "object" && item !== null)
  const container = (kind: string) => (props: Record<string, unknown>, children?: unknown[]) =>
    ({ kind, props, children: clean(children) }) as unknown as UiNode
  const leaf = (kind: string) => (props?: Record<string, unknown>) =>
    ({ kind, props }) as unknown as UiNode

  return {
    col: container("col"),
    row: container("row"),
    box: container("box"),
    dropZone: container("dropZone"),
    dragItem: container("dragItem"),
    text: (content: string | number, props?: Record<string, unknown>) =>
      ({ kind: "text", text: content, props }) as unknown as UiNode,
    icon: (name: string, props?: Record<string, unknown>) =>
      ({ kind: "icon", icon: name, props }) as unknown as UiNode,
    badge: leaf("badge"),
    button: leaf("button"),
    iconButton: leaf("iconButton"),
    switch: leaf("switch"),
    divider: leaf("divider"),
    spacer: leaf("spacer"),
  } as unknown as UiKit
}

function walk(node: FakeNode, visit: (n: FakeNode) => void) {
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

function findNodes(root: FakeNode, predicate: (n: FakeNode) => boolean): FakeNode[] {
  const found: FakeNode[] = []
  walk(root, (node) => {
    if (predicate(node)) found.push(node)
  })
  return found
}

function createHarness(options?: {
  initialFallbacks?: unknown
  catalog?: ModelChoice[]
  session?: { id: string; title?: string; providerId?: string | null; modelId?: string | null; busy?: boolean; version?: number } | null
  isLive?: boolean
  canWrite?: boolean
  serverId?: string | null
  requestResult?: { ok: boolean; status: number } | Error
  dialogPick?: string | null
}) {
  const catalog = options?.catalog ?? [
    { providerId: "anthropic", modelId: "claude-sonnet", name: "Claude Sonnet", providerName: "Anthropic" },
    { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
    { providerId: "google", modelId: "gemini-pro", name: "Gemini Pro", providerName: "Google" },
  ]
  let currentSession = options?.session === undefined
    ? { id: "sess-1", title: "Refactor API", providerId: "anthropic", modelId: "claude-sonnet", busy: false, version: 1 }
    : options.session
  let isLive = options?.isLive ?? true
  let canWrite = options?.canWrite ?? true
  const serverId = options?.serverId === undefined ? "srv-1" : options.serverId

  const globalValues = new Map<string, { value: unknown; version: number }>()
  const sessionValues = new Map<string, { map: Map<string, unknown>; version: number }>()
  const memoryValues = new Map<string, { value: unknown; version: number }>()
  if (options?.initialFallbacks !== undefined) {
    globalValues.set("fallback-models", { value: options.initialFallbacks, version: 1 })
  }

  const requests: unknown[][] = []
  const toasts: Array<{ kind: string; title: string; body?: string }> = []
  const eventHandlers: Array<(event: unknown) => Promise<void> | void> = []
  let registeredPanel: PanelSpec | undefined
  let requestResult = options?.requestResult ?? { ok: true, status: 204 }
  let dialogPick = options?.dialogPick ?? null

  const ctx = {
    GetService(name: string) {
      if (name === "Sessions") {
        return {
          Routed: () => currentSession,
          Get: (id: string) => (currentSession && currentSession.id === id ? currentSession : null),
        }
      }
      if (name === "Servers") {
        return { Current: () => serverId }
      }
      if (name === "Models") {
        return { List: () => catalog }
      }
      if (name === "Server") {
        return {
          IsLive: () => isLive,
          CanWrite: () => canWrite,
          OnEvent: (_prefix: string) => ({
            Connect: (fn: (event: unknown) => Promise<void> | void) => {
              eventHandlers.push(fn)
              return { Disconnect() {} }
            },
          }),
          RequestAsync: async (...args: unknown[]) => {
            requests.push(args)
            if (requestResult instanceof Error) throw requestResult
            return requestResult
          },
        }
      }
      if (name === "Store") {
        return {
          Value: (key: string, defaultValue: unknown) => {
            if (!globalValues.has(key)) globalValues.set(key, { value: defaultValue, version: 0 })
            return {
              Get: () => globalValues.get(key)!.value,
              Set: (val: unknown) => {
                const entry = globalValues.get(key)!
                entry.value = val
                entry.version++
              },
              Version: () => globalValues.get(key)!.version,
            }
          },
          SessionValue: (key: string, defaultValue: unknown) => {
            if (!sessionValues.has(key)) sessionValues.set(key, { map: new Map(), version: 0 })
            return {
              Get: (sid: string) => {
                const map = sessionValues.get(key)!.map
                return map.has(sid) ? map.get(sid) : defaultValue
              },
              Set: (sid: string, val: unknown) => {
                const entry = sessionValues.get(key)!
                entry.map.set(sid, val)
                entry.version++
              },
              Version: () => sessionValues.get(key)!.version,
            }
          },
          Memory: (key: string, defaultValue: unknown) => {
            if (!memoryValues.has(key)) memoryValues.set(key, { value: defaultValue, version: 0 })
            return {
              Get: () => memoryValues.get(key)!.value,
              Set: (val: unknown) => {
                const entry = memoryValues.get(key)!
                entry.value = val
                entry.version++
              },
              Version: () => memoryValues.get(key)!.version,
            }
          },
        }
      }
      if (name === "Toast") {
        return {
          Info: (title: string, body?: string) => toasts.push({ kind: "info", title, body }),
          Error: (title: string, body?: string) => toasts.push({ kind: "error", title, body }),
          Success: (title: string, body?: string) => toasts.push({ kind: "success", title, body }),
        }
      }
      if (name === "Dialog") {
        return {
          SelectAsync: async () => dialogPick,
        }
      }
      throw new Error(`Unexpected service ${name}`)
    },
    AddPanel(spec: PanelSpec) {
      registeredPanel = spec
    },
  } as unknown as WindowContext

  setupFallbackPlugin(ctx, createFakeUi())

  const render = (sessionId = currentSession?.id ?? "sess-1"): FakeNode => {
    let lastMemoKey = ""
    const view = {
      Memo: (_id: string, key: string, build: () => UiNode) => {
        lastMemoKey = key
        return build()
      },
    } as unknown as View
    const node = registeredPanel!.render(view, { sessionId } as PanelProps) as unknown as FakeNode
    expect(lastMemoKey.length).toBeGreaterThan(0)
    return node
  }

  return {
    catalog,
    requests,
    toasts,
    render,
    setSession: (next: typeof currentSession) => { currentSession = next },
    setServerState: (live: boolean, write: boolean) => { isLive = live; canWrite = write },
    setRequestResult: (res: typeof requestResult) => { requestResult = res },
    setDialogPick: (val: string | null) => { dialogPick = val },
    emit: async (event: unknown) => {
      for (const fn of eventHandlers) await fn(event)
    },
    getFallbacks: () => globalValues.get("fallback-models")?.value as ModelChoice[],
  }
}

describe("fallback panel integration", () => {
  test("sanitizes corrupted persisted fallback list on setup", () => {
    const h = createHarness({
      initialFallbacks: [null, { bad: true }, { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" }],
    })
    expect(h.getFallbacks()).toEqual([
      { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
    ])
  })

  test("renders active model, switches to next fallback, saves primary, and restores primary", async () => {
    const h = createHarness({
      initialFallbacks: [
        { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
        { providerId: "google", modelId: "gemini-pro", name: "Gemini Pro", providerName: "Google" },
      ],
    })

    const initialTree = h.render()
    const switchBtn = findNodes(initialTree, (n) => n.kind === "button" && n.props?.text === "Switch to GPT-5")[0]
    expect(switchBtn).toBeDefined()
    expect(switchBtn.props?.disabled).toBe(false)

    // No Restore button before switching
    expect(findNodes(initialTree, (n) => n.kind === "button" && n.props?.text === "Restore")).toHaveLength(0)

    // Trigger primary switch
    await (switchBtn.props?.onPress as () => Promise<void>)()
    expect(h.requests).toEqual([
      ["POST", "/api/session/sess-1/model", { model: { providerID: "openai", id: "gpt-5" } }],
    ])

    // Simulate host updating session model after switch
    h.setSession({ id: "sess-1", title: "Refactor API", providerId: "openai", modelId: "gpt-5", busy: false, version: 2 })
    const afterSwitchTree = h.render()
    const restoreBtn = findNodes(afterSwitchTree, (n) => n.kind === "button" && n.props?.text === "Restore")[0]
    expect(restoreBtn).toBeDefined()
    expect(restoreBtn.props?.disabled).toBe(false)
    expect(findNodes(afterSwitchTree, (n) => n.kind === "badge" && n.props?.text === "Fallback")).toHaveLength(1)

    // Restore saved primary
    await (restoreBtn.props?.onPress as () => Promise<void>)()
    expect(h.requests[1]).toEqual([
      "POST",
      "/api/session/sess-1/model",
      { model: { providerID: "anthropic", id: "claude-sonnet" } },
    ])

    h.setSession({ id: "sess-1", title: "Refactor API", providerId: "anthropic", modelId: "claude-sonnet", busy: false, version: 3 })
    const afterRestoreTree = h.render()
    expect(findNodes(afterRestoreTree, (n) => n.kind === "button" && n.props?.text === "Restore")).toHaveLength(0)
  })

  test("supports direct one-click switch to a non-first fallback row", async () => {
    const h = createHarness({
      initialFallbacks: [
        { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
        { providerId: "google", modelId: "gemini-pro", name: "Gemini Pro", providerName: "Google" },
      ],
    })

    const tree = h.render()
    const directBtn = findNodes(
      tree,
      (n) => n.kind === "iconButton" && n.props?.label === "Switch directly to Gemini Pro",
    )[0]
    expect(directBtn).toBeDefined()
    expect(directBtn.props?.disabled).toBe(false)

    await (directBtn.props?.onPress as () => Promise<void>)()
    expect(h.requests).toEqual([
      ["POST", "/api/session/sess-1/model", { model: { providerID: "google", id: "gemini-pro" } }],
    ])
  })

  test("supports add via dialog, keyboard move, drag-and-drop reorder, and remove", async () => {
    const h = createHarness({ initialFallbacks: [] })
    const emptyTree = h.render()
    expect(findNodes(emptyTree, (n) => n.kind === "text" && n.text === "No fallback models yet")).toHaveLength(1)

    // Add two models via dialog
    h.setDialogPick(modelKey(h.catalog[1]))
    const addBtn = findNodes(emptyTree, (n) => n.kind === "button" && n.props?.text === "Add")[0]
    await (addBtn.props?.onPress as () => Promise<void>)()

    h.setDialogPick(modelKey(h.catalog[2]))
    await (addBtn.props?.onPress as () => Promise<void>)()
    expect(h.getFallbacks().map((m) => m.modelId)).toEqual(["gpt-5", "gemini-pro"])

    // Move second item up via iconButton
    const listTree = h.render()
    const moveUpBtn = findNodes(listTree, (n) => n.kind === "iconButton" && n.props?.label === "Move Gemini Pro up")[0]
    ;(moveUpBtn.props?.onPress as () => void)()
    expect(h.getFallbacks().map((m) => m.modelId)).toEqual(["gemini-pro", "gpt-5"])

    // Drag-and-drop gpt-5 before gemini-pro
    const afterMoveTree = h.render()
    const firstDropZone = findNodes(afterMoveTree, (n) => n.kind === "dropZone")[0]
    ;(firstDropZone.props?.onDrop as (ev: unknown) => void)({
      data: modelKey(h.catalog[1]),
      placement: "before",
    })
    expect(h.getFallbacks().map((m) => m.modelId)).toEqual(["gpt-5", "gemini-pro"])

    // Remove gpt-5
    const afterDropTree = h.render()
    const removeBtn = findNodes(afterDropTree, (n) => n.kind === "iconButton" && n.props?.label === "Remove GPT-5 from fallback list")[0]
    ;(removeBtn.props?.onPress as () => void)()
    expect(h.getFallbacks().map((m) => m.modelId)).toEqual(["gemini-pro"])
  })

  test("handles auto-switch toggle and structured quota error lifecycle end-to-end", async () => {
    const h = createHarness({
      initialFallbacks: [
        { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
      ],
    })

    // Enable auto-switch via UI switch
    const tree = h.render()
    const sw = findNodes(tree, (n) => n.kind === "switch")[0]
    expect(sw.props?.checked).toBe(false)
    ;(sw.props?.onChange as (ev: { checked: boolean }) => void)({ checked: true })

    const readyTree = h.render()
    expect(findNodes(readyTree, (n) => n.kind === "badge" && n.props?.text === "Ready")).toHaveLength(1)

    // Fire start + quota failure + duplicate delivery
    await h.emit({ serverId: "srv-1", type: "session.execution.started", data: { sessionID: "sess-1" } })
    await h.emit({
      serverId: "srv-1",
      type: "session.execution.failed",
      data: { sessionID: "sess-1", error: { type: "provider.quota" } },
    })
    await h.emit({
      serverId: "srv-1",
      type: "session.execution.failed",
      data: { sessionID: "sess-1", error: { type: "provider.quota" } },
    })

    expect(h.requests).toHaveLength(1)
    expect(h.requests[0]).toEqual([
      "POST",
      "/api/session/sess-1/model",
      { model: { providerID: "openai", id: "gpt-5" } },
      { server: "srv-1" },
    ])
    expect(h.toasts).toEqual([
      { kind: "success", title: "Switched to GPT-5.", body: "Submit a new run to continue." },
    ])
  })

  test("renders offline, busy, unavailable model, and sanitized error states cleanly", async () => {
    const h = createHarness({
      initialFallbacks: [
        { providerId: "missing", modelId: "gone", name: "Gone Model", providerName: "Missing" },
        { providerId: "openai", modelId: "gpt-5", name: "GPT-5", providerName: "OpenAI" },
      ],
      requestResult: { ok: false, status: 500 },
    })

    // Trigger a failing manual switch to inspect error banner
    const tree = h.render()
    expect(findNodes(tree, (n) => n.kind === "text" && n.text === "Unavailable on this server")).toHaveLength(1)
    const switchBtn = findNodes(tree, (n) => n.kind === "button" && n.props?.text === "Switch to GPT-5")[0]
    await (switchBtn.props?.onPress as () => Promise<void>)()

    const errorTree = h.render()
    expect(findNodes(errorTree, (n) => n.kind === "text" && n.text === "Unable to switch model (HTTP 500).")).toHaveLength(1)

    // Offline state disables switching
    h.setServerState(false, false)
    const offlineTree = h.render()
    expect(findNodes(offlineTree, (n) => n.kind === "badge" && n.props?.text === "Offline").length).toBeGreaterThanOrEqual(1)
    const disabledSwitch = findNodes(offlineTree, (n) => n.kind === "button" && n.props?.text === "Switch to GPT-5")[0]
    expect(disabledSwitch.props?.disabled).toBe(true)
  })
})
