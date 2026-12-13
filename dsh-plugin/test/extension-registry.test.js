import test from "node:test"
import assert from "node:assert/strict"
import { ExtensionRegistry, formatExtensionRegistry } from "../src/extension-registry.mjs"
import { toolCatalog } from "../src/gateway-client.mjs"
import { publicRoles } from "../src/crew/roles.mjs"
import { STANDARD_MODALITIES } from "../src/storyboard/modalities.mjs"

test("the extension registry loads modality, role and gateway tool tables and formats them", () => {
  const registry = new ExtensionRegistry()
  for (const row of STANDARD_MODALITIES) registry.register("modalities", row)
  for (const row of publicRoles()) registry.register("roles", row)
  for (const row of toolCatalog()) registry.register("tools", row)

  const formatted = registry.format()
  assert.equal(formatted.modalities.length, STANDARD_MODALITIES.length)
  assert.equal(formatted.roles.length, 12)
  assert.equal(formatted.tools.length, 16)
  assert.match(formatExtensionRegistry(registry), /tools \(16\): film_create_project/)
})

test("the registry rejects duplicate module IDs and tool names with a stable error", () => {
  const registry = new ExtensionRegistry()
  registry.register("tools", { name: "film_sample" })
  assert.throws(() => registry.register("tools", { name: "film_sample" }), (error) => error.code === "EXTENSION_DUPLICATE" && error.id === "film_sample")
  registry.register("roles", { id: "01", key: "screenwriter" })
  assert.throws(() => registry.register("roles", { id: "01", key: "other" }), (error) => error.code === "EXTENSION_DUPLICATE")
})
