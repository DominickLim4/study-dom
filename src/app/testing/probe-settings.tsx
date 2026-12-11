import { useId, useState } from 'react'

// The control of the probe's rows in Configurações, loaded on demand as a module's row control is:
// a checkbox with its label, so a test can see the control work.

export function ProbeSettingRow() {
  const id = useId()
  const [on, setOn] = useState(false)
  return (
    <label htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={on}
        onChange={(event) => {
          setOn(event.currentTarget.checked)
        }}
      />{' '}
      Ligar a sonda
    </label>
  )
}
