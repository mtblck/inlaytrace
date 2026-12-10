import { defineConfig } from 'tsdown'

// Two ESM entries, the main one and `inlaytrace/experimental`, plus their type declarations
// (code both share goes in a chunk of its own). `neutral`: no Node or browser
// built-ins are used, so the same build runs in browsers, workers and Node.
export default defineConfig({
  entry: ['src/index.ts', 'src/experimental.ts'],
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  dts: true,
  clean: true,
})
