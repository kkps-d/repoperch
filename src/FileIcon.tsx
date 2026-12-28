import { themeIcons } from 'seti-icons'

const lookup = themeIcons({
  blue: '#68bcff',
  grey: '#a1b4c4',
  'grey-light': '#cee0ef',
  green: '#95d77c',
  orange: '#ffad72',
  pink: '#fa92bc',
  purple: '#c198ff',
  red: '#ff8279',
  white: '#d6dee7',
  yellow: '#ffda71',
  ignore: '#8996a4',
})

export function FileIcon({ path }: { path: string }) {
  const name = path.split('/').at(-1)!
  const { svg, color } = lookup(name)
  // Only render SVG supplied by the bundled theme. Paths never enter the markup.
  return (
    <span
      className="file-icon"
      aria-hidden="true"
      style={{ fill: color }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
