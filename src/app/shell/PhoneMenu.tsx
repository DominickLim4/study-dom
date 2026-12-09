import { Menu as MenuIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTrigger, IconButton } from '@/ui'
import type { Route } from '@/app/router'
import { strings } from '@/app/strings'
import { ProfileEntry } from '@/app/profile-host'
import { BrandMark } from './BrandMark'
import { areaOf, type NavGroup } from './nav-model'
import { NavList, type NavCounts } from './NavList'
import { SidebarFiles } from './SidebarFiles'

/** On a phone the sidebar folds into this full-screen sheet behind the menu button. */
export function PhoneMenu({
  route,
  apple,
  counts,
  groups,
  files,
}: {
  route: Route
  apple: boolean
  counts: NavCounts
  /** The groups as the person arranged them. */
  groups: readonly NavGroup[]
  /** Whether "Minhas notas" is shown: not while Notas is hidden. */
  files: boolean
}) {
  const [open, setOpen] = useState(false)
  const navigated = useRef(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <IconButton
          label={strings.shell.openMenu}
          icon={<MenuIcon />}
          ground="frame"
          data-tour="nav"
        />
      </DialogTrigger>
      <DialogContent
        title={
          <span className="app-brand-title">
            <BrandMark />
            {strings.appName}
          </span>
        }
        variant="sheet"
        className="app-phone-menu"
        onOpenAutoFocus={(event) => {
          // Start on the screen you are on, so Tab and arrows go from there.
          const current = document.querySelector<HTMLElement>(
            '.app-phone-nav [aria-current="page"]',
          )
          if (current === null) return
          event.preventDefault()
          current.focus()
        }}
        onCloseAutoFocus={(event) => {
          // After choosing a destination, focus goes to the new screen's title instead.
          if (navigated.current) event.preventDefault()
          navigated.current = false
        }}
      >
        {/* As in the sidebar: the destinations, the tree in the height that is left (it scrolls on
            its own), and Configurações at the foot, always in reach. */}
        <nav aria-label={strings.nav.label} className="app-phone-nav">
          <NavList
            current={route}
            groups={groups}
            counts={counts}
            onNavigate={(event) => {
              navigated.current = event.currentTarget.getAttribute('aria-current') !== 'page'
              setOpen(false)
            }}
            profile={
              <ProfileEntry
                current={areaOf(route) === 'profile'}
                onNavigate={(event) => {
                  navigated.current = event.currentTarget.getAttribute('aria-current') !== 'page'
                  setOpen(false)
                }}
              />
            }
            between={
              files ? (
                <SidebarFiles
                  route={route}
                  apple={apple}
                  variant="sheet"
                  onNavigate={() => {
                    navigated.current = true
                    setOpen(false)
                  }}
                />
              ) : null
            }
          />
        </nav>
      </DialogContent>
    </Dialog>
  )
}
