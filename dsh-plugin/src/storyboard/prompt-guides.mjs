import { readFileSync } from 'node:fs'

// Shared by both dialect and capability checks without experimental JSON imports.
export default JSON.parse(readFileSync(new URL('./data/prompt-guides.json', import.meta.url), 'utf8'))
