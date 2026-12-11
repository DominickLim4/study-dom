import { placeHref, useModuleHost, usePane, type ScreenProps } from '@/kernel'
import { TrackScreen, TracksScreen } from './area'
import { useTracksServices } from './context'
import { listPlace, type TracksLocation } from './places'
import { importRoadmap, newCategoryShown, newRoadmap, useNewCategoryAsked } from './requests'

// Roadmaps' screens as the shell loads them (on demand, from ./module): the list and a roadmap.
// Their links move the pane they are shown in, or open beside it with a modifier; a roadmap waits
// for its map's code under its own name.

export function TracksRoute({ location, headingRef }: ScreenProps<TracksLocation>) {
  const services = useTracksServices()
  const { local } = useModuleHost()
  const pane = usePane()
  const categoryAsked = useNewCategoryAsked()
  if (location.kind === 'track') {
    return (
      <TrackScreen
        path={location.path}
        headingRef={headingRef}
        tracksHref={placeHref(listPlace())}
        onBack={() => {
          pane.go(listPlace())
        }}
        services={services}
        local={local}
      />
    )
  }
  return (
    <TracksScreen
      headingRef={headingRef}
      services={services}
      onNew={newRoadmap}
      onImport={importRoadmap}
      local={local}
      newCategoryPending={categoryAsked}
      onNewCategoryShown={newCategoryShown}
    />
  )
}
