const CATEGORIES = new Set(["modalities", "roles", "tools"])

function extensionId(category, entry) {
  return String(category === "tools" ? entry?.name : entry?.id || entry?.key || "").trim()
}

/** Registry shared by capability modes, crew roles and Host tools. */
export class ExtensionRegistry {
  #entries = new Map([...CATEGORIES].map((category) => [category, new Map()]))

  register(category, entry) {
    if (!CATEGORIES.has(category)) throw Object.assign(new Error(`Unknown extension category: ${category}`), { code: "EXTENSION_CATEGORY_UNKNOWN" })
    const id = extensionId(category, entry)
    if (!id) throw Object.assign(new Error(`${category} extension requires an id or name`), { code: "EXTENSION_ID_REQUIRED" })
    if (category === "tools" && !/^[A-Za-z0-9_-]+$/.test(id)) throw Object.assign(new Error(`Invalid tool extension name: ${id}`), { code: "TOOL_NAME_INVALID" })
    const rows = this.#entries.get(category)
    if (rows.has(id)) throw Object.assign(new Error(`Duplicate ${category} extension: ${id}`), { code: "EXTENSION_DUPLICATE", category, id })
    rows.set(id, entry)
    return entry
  }

  list(category) {
    if (!CATEGORIES.has(category)) throw Object.assign(new Error(`Unknown extension category: ${category}`), { code: "EXTENSION_CATEGORY_UNKNOWN" })
    return [...this.#entries.get(category).values()]
  }

  format() {
    return Object.fromEntries([...CATEGORIES].map((category) => [category, this.list(category).map((entry) => ({
      id: extensionId(category, entry),
      label: String(entry.name || entry.zh || entry.key || entry.id || ""),
    }))]))
  }
}

export function formatExtensionRegistry(registry) {
  const formatted = registry.format()
  return Object.entries(formatted).map(([category, entries]) => `${category} (${entries.length}): ${entries.map((item) => item.id).join(", ")}`).join("\n")
}
