import plugin from "@opencode/plugin"
import * as ui from "@opencode/ui"
import { setupFallbackPlugin } from "./controller"

export default plugin.defineWindow((ctx) => {
  setupFallbackPlugin(ctx, ui)
})
