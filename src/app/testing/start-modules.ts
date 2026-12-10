import { startModules } from '@/app/modules'

// The browser tests run the app as src/main.tsx starts it: the app's modules and the navigation
// they move by are installed before any test renders a screen or reads an address. A test that
// installs other modules (the probe) puts them over these and takes them away again.
startModules()
