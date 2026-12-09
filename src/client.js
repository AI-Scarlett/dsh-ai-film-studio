/**
 * Root-package browser entry.
 *
 * The actual bundle registers itself through `window.__ModuleLoader__.load`;
 * importing it from the root shim keeps the install root valid without copying
 * the 8k-line client into a second location.
 */
import "../dsh-plugin/src/client.js"
