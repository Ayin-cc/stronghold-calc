import { useState } from 'react'
import { anyMatches } from '../state/search'
import { ImageTile, Modal } from './controls'

export interface PickerChoice {
  id: string
  name: string
  detail?: string
  image?: string | null
}

export function SearchPicker({ title, choices, onChoose, onDismiss }: {
  title: string
  choices: PickerChoice[]
  onChoose: (id: string) => void
  onDismiss: () => void
}) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = choices.filter((choice) => anyMatches([choice.name, choice.detail], term))
  return (
    <Modal title={title} className="picker-dialog" onDismiss={onDismiss}>
      {(close) => (
        <>
          <input className="control picker-search" placeholder={`搜索${title}：名称或拼音`} aria-label={`搜索${title}名称或拼音`}
            value={query} onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || !matches.length) return
              event.preventDefault()
              onChoose(matches[0].id)
              close()
            }} />
          <div className="picker-list">
            {matches.map((choice) => (
              <button key={choice.id} className="picker-option"
                onClick={() => { onChoose(choice.id); close() }}>
                {choice.image && <ImageTile className="small-tile" name={choice.name} path={choice.image} />}
                <span>
                  <span className="choice-name">{choice.name}</span>
                  {choice.detail && <small className="secondary">{choice.detail}</small>}
                </span>
              </button>
            ))}
            {!matches.length && <p className="picker-empty secondary" role="status">没有匹配的选项</p>}
          </div>
        </>
      )}
    </Modal>
  )
}
