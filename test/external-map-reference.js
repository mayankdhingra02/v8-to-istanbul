const { test } = require('tap')
const path = require('path')
const { pathToFileURL } = require('url')
const v8toIstanbul = require('../')

const source = 'export const answer: number = 42;\n'
const generated = 'exports.answer = 42;\n'
const sourceMap = JSON.stringify({
  version: 3,
  file: 'generated.js',
  sources: ['original.ts'],
  sourcesContent: [source],
  names: [],
  mappings: 'AAAA'
})

const cases = [
  { name: 'plain filename', filename: 'plain.js.map', reference: 'plain.js.map' },
  { name: 'encoded braces', filename: '{orderId}.js.map', reference: '%7BorderId%7D.js.map' },
  { name: 'encoded space', filename: 'order info.js.map', reference: 'order%20info.js.map' },
  { name: 'encoded Unicode', filename: 'caf\u00e9.js.map', reference: 'caf%C3%A9.js.map' },
  { name: 'encoded percent', filename: '100%.js.map', reference: '100%25.js.map' },
  { name: 'decode exactly once', filename: 'literal%20name.js.map', reference: 'literal%2520name.js.map' },
  { name: 'legacy raw valid escape', filename: 'literal%20name.js.map', reference: 'literal%20name.js.map' },
  { name: 'decoded path preferred', filename: 'preferred name.js.map', reference: 'preferred%20name.js.map' },
  { name: 'encoded hash', filename: 'hash#value.js.map', reference: 'hash%23value.js.map' },
  { name: 'literal hash', filename: 'hash#value.js.map', reference: 'hash#value.js.map' },
  { name: 'literal percent', filename: '100%.js.map', reference: '100%.js.map' },
  { name: 'incomplete escape', filename: 'map%2.js.map', reference: 'map%2.js.map' },
  { name: 'nonhex escape', filename: 'map%ZZ.js.map', reference: 'map%ZZ.js.map' },
  { name: 'invalid UTF-8 escape', filename: 'map%FF.js.map', reference: 'map%FF.js.map' },
  { name: 'literal plus', filename: 'plus+value.js.map', reference: 'plus+value.js.map' },
  { name: 'encoded plus', filename: 'plus+value.js.map', reference: 'plus%2Bvalue.js.map' },
  { name: 'nested encoded filename', filename: 'order info.js.map', reference: 'maps/order%20info.js.map', nested: true },
  { name: 'literal question mark', filename: 'query?value.js.map', reference: 'query?value.js.map', skip: process.platform === 'win32' },
  { name: 'encoded question mark', filename: 'query?value.js.map', reference: 'query%3Fvalue.js.map', skip: process.platform === 'win32' }
]

for (const style of ['line', 'block']) {
  for (const fileURL of [false, true]) {
    for (const entry of cases) {
      test(`${style} map comment, ${fileURL ? 'file URL' : 'native path'}, ${entry.name}`, { skip: entry.skip }, async t => {
        const comment = style === 'line'
          ? `//# sourceMappingURL=${entry.reference}`
          : `/*# sourceMappingURL=${entry.reference} */`
        const files = { 'generated.js': generated + comment + '\n' }
        if (entry.nested) files.maps = { [entry.filename]: sourceMap }
        else files[entry.filename] = sourceMap
        if (entry.name === 'decode exactly once') {
          files['literal name.js.map'] = sourceMap.replace(/original\.ts/g, 'wrong.ts')
        }
        if (entry.name === 'decoded path preferred') {
          files['preferred%20name.js.map'] = sourceMap.replace(/original\.ts/g, 'wrong.ts')
        }
        const dir = t.testdir(files)
        const script = path.join(dir, 'generated.js')
        const converter = v8toIstanbul(fileURL ? pathToFileURL(script).href : script, 0)
        await converter.load()
        converter.applyCoverage([{
          functionName: '',
          ranges: [{ startOffset: 0, endOffset: generated.length, count: 1 }],
          isBlockCoverage: true
        }])
        const coverage = converter.toIstanbul()
        const original = path.join(dir, 'original.ts')
        t.same(Object.keys(coverage), [original], 'loads the intended source map')
        t.same(coverage[original].s, { 0: 1 }, 'maps real coverage to the original source')
        t.equal(coverage[original].statementMap[0].end.column, source.trimEnd().length, 'retains original source extent')
      })
    }
  }
}

for (const reference of ['missing.js.map', 'missing%2.js.map']) {
  test(`a missing map remains an error: ${reference}`, async t => {
    const dir = t.testdir({ 'generated.js': generated + `//# sourceMappingURL=${reference}\n` })
    const converter = v8toIstanbul(path.join(dir, 'generated.js'))
    await t.rejects(converter.load(), /ENOENT/, 'does not silently discard a missing map')
  })
}

test('does not fall back to a raw filename after a non-ENOENT read error', async t => {
  const dir = t.testdir({
    'generated.js': generated + '//# sourceMappingURL=directory%20name.js.map\n',
    'directory name.js.map': {},
    'directory%20name.js.map': sourceMap
  })
  const converter = v8toIstanbul(path.join(dir, 'generated.js'))
  await t.rejects(converter.load(), /EISDIR/, 'preserves the decoded path read error')
})
