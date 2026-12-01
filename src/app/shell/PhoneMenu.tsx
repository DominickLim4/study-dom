import { Menu as MenuIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTrigger, IconButton } from '@/ui'
import type { Route } from '@/app/router'
import { strings } from '@/app/strings'
import { NavList } from './NavList'

/** On a phone the sidebar folds into this full-screen sheet behind the menu button. */
export function PhoneMenu({ route }: { route: Route }) {
  const [open, setOpen] = useState(false)
  const navigated = useRef(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <IconButton label={strings.shell.openMenu} icon={<MenuIcon />} ground="frame" />
      </DialogTrigger>
      <DialogContent
        title={strings.appName}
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
        <nav aria-label={strings.nav.label} className="app-phone-nav">
          <NavList
            current={route}
            onNavigate={(event) => {
              navigated.current = event.currentTarget.getAttribute('aria-current') !== 'page'
              setOpen(false)
            }}
          />
        </nav>
      </DialogContent>
    </Dialog>
  )
}
