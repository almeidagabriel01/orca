import { useState, type SetStateAction } from 'react'

/** `provider:id` being renamed inline, scoped to its owner so switching hosts drops the edit. */
export function useEditingNameKey(accountOwnerKey: string): {
  editingNameKey: string | null
  setEditingNameKey: (next: SetStateAction<string | null>) => void
} {
  const [renameSession, setRenameSession] = useState<{ ownerKey: string; key: string } | null>(null)
  const editingNameKey = renameSession?.ownerKey === accountOwnerKey ? renameSession.key : null
  const setEditingNameKey = (next: SetStateAction<string | null>): void =>
    setRenameSession((current) => {
      const active = current?.ownerKey === accountOwnerKey ? current.key : null
      const resolved = typeof next === 'function' ? next(active) : next
      return resolved ? { ownerKey: accountOwnerKey, key: resolved } : null
    })
  return { editingNameKey, setEditingNameKey }
}
