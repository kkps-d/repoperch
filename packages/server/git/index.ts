export {
  ReadError,
  missing,
  stat,
  samePath,
  directoryInfo,
  directoryIdentity,
  type Repository,
} from '@repoperch/discovery'
export { unsupported, stale, unavailable } from './errors.ts'
export { hash } from './hash.ts'
export { gitReader, type Git } from './runner.ts'
export { discover, type ReadGuard } from './repository.ts'
