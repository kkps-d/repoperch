type Associations = Record<string, string>
declare const __MATERIAL_ICONS__: {
  names: Associations
  extensions: Associations
  closedFolder: string
  closedFolders: Associations
  folders: Associations
  file: string
  folder: string
}

const theme = __MATERIAL_ICONS__
const base =
  import.meta.env.BASE_URL + (import.meta.env.DEV ? 'node_modules/material-icon-theme/icons/' : 'icons/')

function lookup(table: Associations, key: string) {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

function fileIcon(name: string) {
  const exact = lookup(theme.names, name)
  if (exact) return exact
  // Prefer compound extensions such as test.ts over ts.
  for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
    const match = lookup(theme.extensions, name.slice(dot + 1))
    if (match) return match
  }
  return theme.file
}

export function FileIcon({
  path,
  folder = false,
  expanded = true,
}: {
  path: string
  folder?: boolean
  expanded?: boolean
}) {
  const name = path.split('/').at(-1)!.toLowerCase()
  const icon = folder
    ? (lookup(expanded ? theme.folders : theme.closedFolders, name) ??
      (expanded ? theme.folder : theme.closedFolder))
    : fileIcon(name)
  return <img className="file-icon" src={base + icon} alt="" draggable={false} />
}
