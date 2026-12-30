import type { Change } from '@/data/model'

export function saveFile(file: Change) {
  const blob = new Blob([file.after ?? file.before ?? ''], { type: 'text/plain' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = file.path.split('/').at(-1)!
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
