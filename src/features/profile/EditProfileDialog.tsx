import { ImageUp, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react'
import { imageUrl, revokeImageUrl } from '@/session/image-urls'
import { PROFILE_LIMITS, isProfileInputError, type ProfileIdentityState } from '@/session/profile'
import { Button, Dialog, DialogContent } from '@/ui'
import { isSettingsUnreadableError } from '@/vault'
import { deckMediaType, hasDeckMediaSignature } from '@/vault/deck-format'
import { Avatar } from './Avatar'
import { profileStrings } from './strings'

const text = profileStrings.editor
const ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg'

const length = (value: string) => Array.from(value.trim()).length
const lines = (value: string) => value.trim().split(/\r\n?|\n/u).length

type AvatarChange =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'set'; bytes: Uint8Array; fileName: string; url: string }

/** The same checks the vault makes before writing an avatar, so the error shows as it is chosen. */
function avatarProblem(bytes: Uint8Array, fileName: string): string | null {
  if (deckMediaType(fileName) === null) return text.avatarType
  if (bytes.length > PROFILE_LIMITS.avatarBytes) return text.avatarSize
  if (!hasDeckMediaSignature(fileName, bytes)) return text.avatarContent
  return null
}

export interface EditProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile: ProfileIdentityState
  announce: (message: string, tone: 'positive' | 'negative') => void
}

/** "Editar perfil": name, bio and avatar, checked as typed or chosen, written together on Salvar. */
export function EditProfileDialog({
  open,
  onOpenChange,
  profile,
  announce,
}: EditProfileDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={text.title} className="pf-dialog">
        {open ? (
          <EditForm
            profile={profile}
            announce={announce}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function EditForm({
  profile,
  announce,
  onDone,
}: {
  profile: ProfileIdentityState
  announce: EditProfileDialogProps['announce']
  onDone: () => void
}) {
  const id = useId()
  const initial =
    profile.identity.status === 'ready' ? profile.identity.value : { name: '', bio: '' }
  const [name, setName] = useState(initial.name)
  const [bio, setBio] = useState(initial.bio)
  const [avatar, setAvatar] = useState<AvatarChange>({ kind: 'keep' })
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // The preview's object URL lives as long as the choice.
  useEffect(
    () => () => {
      if (avatar.kind === 'set') revokeImageUrl(avatar.url)
    },
    [avatar],
  )

  const nameLength = length(name)
  const bioLength = length(bio)
  const nameError = nameLength > PROFILE_LIMITS.name ? text.nameTooLong(PROFILE_LIMITS.name) : null
  const bioError =
    bioLength > PROFILE_LIMITS.bio || lines(bio) > PROFILE_LIMITS.bioLines
      ? text.bioTooLong(PROFILE_LIMITS.bio, PROFILE_LIMITS.bioLines)
      : null
  const hasImage =
    avatar.kind === 'set' || (avatar.kind === 'keep' && profile.avatar.status === 'ready')

  const choose = (file: File) => {
    file.arrayBuffer().then(
      (buffer) => {
        const bytes = new Uint8Array(buffer)
        const problem = avatarProblem(bytes, file.name)
        setAvatarError(problem)
        if (problem !== null) return
        const url = imageUrl(bytes, deckMediaType(file.name) ?? file.type)
        setAvatar({ kind: 'set', bytes, fileName: file.name, url })
      },
      () => {
        setAvatarError(text.avatarRead)
      },
    )
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (nameError !== null || bioError !== null || busy) return
    setBusy(true)
    setFailure(null)
    const write = async () => {
      if (name !== initial.name || bio !== initial.bio) await profile.save({ name, bio })
      if (avatar.kind === 'set') await profile.setAvatar(avatar.bytes, avatar.fileName)
      if (avatar.kind === 'remove') await profile.removeAvatar()
    }
    write().then(
      () => {
        announce(text.saved, 'positive')
        onDone()
      },
      (error: unknown) => {
        setBusy(false)
        if (isProfileInputError(error, 'name')) setFailure(text.nameTooLong(PROFILE_LIMITS.name))
        else if (isProfileInputError(error, 'bio')) {
          setFailure(text.bioTooLong(PROFILE_LIMITS.bio, PROFILE_LIMITS.bioLines))
        } else if (isProfileInputError(error, 'type')) setAvatarError(text.avatarType)
        else if (isProfileInputError(error, 'content')) setAvatarError(text.avatarContent)
        else if (isProfileInputError(error, 'too-large')) setAvatarError(text.avatarSize)
        else if (isSettingsUnreadableError(error)) setFailure(text.settingsUnreadable)
        else setFailure(text.saveFailed)
      },
    )
  }

  return (
    <form className="pf-form" onSubmit={submit} noValidate>
      <div className="pf-form-avatar" role="group" aria-labelledby={`${id}-avatar`}>
        <Avatar
          image={avatar.kind === 'remove' ? { status: 'none' } : profile.avatar}
          preview={avatar.kind === 'set' ? avatar.url : null}
          name={name}
          size="md"
        />
        <div className="pf-form-avatar-body">
          <p id={`${id}-avatar`} className="ui-field-label">
            {text.avatar}
          </p>
          <div className="pf-form-avatar-actions">
            <Button
              size="sm"
              icon={<ImageUp />}
              aria-describedby={`${id}-avatar-hint${avatarError === null ? '' : ` ${id}-avatar-error`}`}
              onClick={() => fileInput.current?.click()}
            >
              {hasImage ? text.replace : text.choose}
            </Button>
            {hasImage ? (
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 />}
                onClick={() => {
                  setAvatar({ kind: 'remove' })
                  setAvatarError(null)
                }}
              >
                {text.remove}
              </Button>
            ) : null}
          </div>
          <p id={`${id}-avatar-hint`} className="ui-field-hint">
            {avatar.kind === 'remove' ? text.removed : text.avatarHint}
          </p>
          {avatarError === null ? null : (
            <p id={`${id}-avatar-error`} className="ui-field-error" role="alert">
              {avatarError}
            </p>
          )}
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            hidden
            data-testid="profile-avatar-input"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) choose(file)
            }}
          />
        </div>
      </div>

      <div className="ui-field">
        <label htmlFor={`${id}-name`} className="ui-field-label">
          {text.name}
        </label>
        <input
          id={`${id}-name`}
          className="ui-input"
          value={name}
          autoComplete="name"
          aria-invalid={nameError !== null || undefined}
          aria-describedby={`${id}-name-hint${nameError === null ? '' : ` ${id}-name-error`}`}
          onChange={(event) => {
            setName(event.target.value)
          }}
        />
        <p id={`${id}-name-hint`} className="ui-field-hint pf-count">
          {text.nameHint(nameLength, PROFILE_LIMITS.name)}
        </p>
        {nameError === null ? null : (
          <p id={`${id}-name-error`} className="ui-field-error">
            {nameError}
          </p>
        )}
      </div>

      <div className="ui-field">
        <label htmlFor={`${id}-bio`} className="ui-field-label">
          {text.bio}
        </label>
        <textarea
          id={`${id}-bio`}
          className="ui-input pf-textarea"
          rows={4}
          value={bio}
          aria-invalid={bioError !== null || undefined}
          aria-describedby={`${id}-bio-hint${bioError === null ? '' : ` ${id}-bio-error`}`}
          onChange={(event) => {
            setBio(event.target.value)
          }}
        />
        <p id={`${id}-bio-hint`} className="ui-field-hint pf-count">
          {text.bioHint(bioLength, PROFILE_LIMITS.bio, PROFILE_LIMITS.bioLines)}
        </p>
        {bioError === null ? null : (
          <p id={`${id}-bio-error`} className="ui-field-error">
            {bioError}
          </p>
        )}
      </div>

      {failure === null ? null : (
        <p className="ui-field-error" role="alert">
          {failure}
        </p>
      )}
      <footer className="pf-form-footer">
        <Button type="button" onClick={onDone}>
          {text.cancel}
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={nameError !== null || bioError !== null}
        >
          {text.save}
        </Button>
      </footer>
    </form>
  )
}
