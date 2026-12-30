// CreateProcessW counts UTF-16 units, including separators, quoting and NUL.
// Use the same boundaries on every OS so POSIX runs exercise the split too.
export function testBatches(files, executable = process.execPath) {
  const limit = 24000
  const base = executable.length + 3 + "--test".length + 1 + 1
  const result = []
  let batch = [], length = base
  for (const file of files) {
    // Absolute .test.js paths cannot end in a backslash or contain " on Windows.
    const cost = file.length + 3
    if (base + cost > limit) throw new RangeError("Test path exceeds the command line budget")
    if (length + cost > limit) {
      result.push(batch)
      batch = []
      length = base
    }
    batch.push(file)
    length += cost
  }
  if (batch.length) result.push(batch)
  return result
}
