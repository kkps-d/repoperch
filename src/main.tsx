import { mount } from './mount'
import { liveProvider } from './data/live'

if (new URLSearchParams(location.search).get('demo') === '1') {
  void import('./data/mock').then(({ mockProvider }) => mount(mockProvider()))
} else {
  mount(liveProvider(), true)
}
