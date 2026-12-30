import { ReadError } from '@repoperch/discovery'
export const unsupported = () =>
  new ReadError(422, 'UNSUPPORTED', 'This repository or file cannot be read safely.')
export const stale = () =>
  new ReadError(409, 'SNAPSHOT_CHANGED', 'The checkout changed. Refresh the file list.', true)
export const unavailable = () =>
  new ReadError(
    422,
    'OBJECT_UNAVAILABLE',
    'A required Git object or repository record is unavailable.',
  )
