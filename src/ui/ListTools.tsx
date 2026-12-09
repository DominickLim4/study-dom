import { ArrowDownUp, Search } from 'lucide-react'
import { useId } from 'react'
import { Button } from './Button'
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from './Menu'
import { SegmentedControl, type SegmentedOption } from './SegmentedControl'
import './list-tools.css'

export interface ListToolsProps<Filter extends string, Sort extends string> {
  /** Names the row for assistive technology ("Organizar os cursos"). */
  label: string
  search: {
    label: string
    placeholder: string
    value: string
    onChange: (value: string) => void
  }
  filter: {
    label: string
    value: Filter
    options: readonly SegmentedOption<Filter>[]
    onChange: (value: Filter) => void
  }
  sort: {
    /** What is being chosen ("Ordem"): said before the choice in the button's name. */
    label: string
    value: Sort
    options: readonly { value: Sort; label: string }[]
    onChange: (value: Sort) => void
  }
  /**
   * What the list shows now, said politely to assistive technology as the search or the filter
   * change it ("5 cursos", "Nenhum curso encontrado"); '' says nothing.
   */
  status?: string
}

/**
 * The row over a long list: a search by name, a filter by state (a segmented control) and the
 * order (a menu that names the current one). The list itself reacts at once; nothing animates.
 */
export function ListTools<Filter extends string, Sort extends string>({
  label,
  search,
  filter,
  sort,
  status = '',
}: ListToolsProps<Filter, Sort>) {
  const id = useId()
  const current = sort.options.find((option) => option.value === sort.value)?.label ?? ''
  return (
    <div className="ui-list-tools" role="group" aria-label={label}>
      <div className="ui-list-search">
        <Search className="ui-list-search-icon" aria-hidden="true" />
        <label htmlFor={`${id}-search`} className="ui-visually-hidden">
          {search.label}
        </label>
        <input
          id={`${id}-search`}
          className="ui-input"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={search.placeholder}
          value={search.value}
          onChange={(event) => {
            search.onChange(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && search.value !== '') {
              event.preventDefault()
              event.stopPropagation()
              search.onChange('')
            }
          }}
        />
      </div>
      <SegmentedControl
        label={filter.label}
        value={filter.value}
        options={filter.options}
        onValueChange={filter.onChange}
      />
      <Menu>
        <MenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="ui-list-sort"
            icon={<ArrowDownUp aria-hidden="true" />}
            aria-label={`${sort.label}: ${current}`}
          >
            {current}
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuRadioGroup<Sort>
            label={sort.label}
            value={sort.value}
            values={sort.options.map((option) => option.value)}
            onValueChange={sort.onChange}
          >
            {sort.options.map((option) => (
              <MenuRadioItem key={option.value} value={option.value}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <p className="ui-visually-hidden" role="status">
        {status}
      </p>
    </div>
  )
}
