import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { defineConfig } from 'vite'

const require = createRequire(import.meta.url)
const manifest = require.resolve('material-icon-theme/dist/material-icons.json')
const theme = require(manifest)

// Send only the dark theme's associations to the browser. SVGs load on demand.
const assets = new Map()
function asset(id) {
  const path = resolve(dirname(manifest), theme.iconDefinitions[id].iconPath)
  assets.set(basename(path), path)
  return basename(path)
}
function associations(entries) {
  return Object.fromEntries(Object.entries(entries).map(([key, id]) => [key.toLowerCase(), asset(id)]))
}

export default defineConfig({
  build: {
    rollupOptions: {
      output: { manualChunks: { 'file-icons': ['./src/FileIcon.tsx'] } },
    },
  },
  define: {
    __MATERIAL_ICONS__: JSON.stringify({
      names: associations(theme.fileNames),
      extensions: associations(theme.fileExtensions),
      closedFolders: associations(theme.folderNames),
      folders: associations(theme.folderNamesExpanded),
      closedFolder: asset(theme.folder),
      file: asset(theme.file),
      folder: asset(theme.folderExpanded),
    }),
  },
  plugins: [
    {
      name: 'material-icon-assets',
      apply: 'build',
      generateBundle() {
        for (const [name, path] of assets) {
          this.emitFile({ type: 'asset', fileName: 'icons/' + name, source: readFileSync(path) })
        }
      },
    },
  ],
})
