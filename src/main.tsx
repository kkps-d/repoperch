import { mount } from './app/mount'
import { liveProvider } from './data/live'

if (new URLSearchParams(location.search).get('demo') === '1') {
  void import('./data/mock/provider').then(({ mockProvider }) => mount(mockProvider()))
} else {
  mount(liveProvider(), true)
}
