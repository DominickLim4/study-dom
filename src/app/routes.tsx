import type { Ref } from 'react'
import { HomeScreen } from '@/features/home'
import { SettingsScreen } from '@/features/settings'
import { routeHref, type Route } from './router'
import { useTheme, useThemeController } from './theme/ThemeContext'

export interface RouteViewProps {
  route: Route
  headingRef: Ref<HTMLHeadingElement>
}

/** The screen for each route. Screens get what they need from the app as props. */
export function RouteView({ route, headingRef }: RouteViewProps) {
  const theme = useThemeController()
  const { preference, resolved } = useTheme()

  switch (route.name) {
    case 'home':
      return <HomeScreen headingRef={headingRef} />
    case 'settings':
      return (
        <SettingsScreen
          section={route.section}
          sectionHref={(section) => routeHref({ name: 'settings', section })}
          headingRef={headingRef}
          appearance={{
            preference,
            systemDark: preference === 'system' && resolved === 'dark',
            onChange: (next) => {
              void theme.setPreference(next)
            },
          }}
        />
      )
  }
}
