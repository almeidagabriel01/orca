import React from 'react'
import { Cloud } from 'lucide-react'
import { HostRowIcon } from '../../host-picker/host-row-icon'
import { RunTargetRow } from './RunTargetComboboxRow'
import { RecipesSubmenuRow } from './RunTargetSubmenus'
import {
  CLOUD_RUN_TARGET_LABEL,
  type EphemeralVmRecipeOption,
  type RunTargetHostOption,
  type RunTargetRowModel
} from './run-target-options'

/** The scrolling rows of the run-target picker; Add host is pinned below them. */
export default function RunTargetRowList({
  rows,
  armedKey,
  listId,
  selectedHostId,
  selectedRecipeId,
  matchedRecipes,
  recipesOpen,
  onArm,
  onRecipesOpenChange,
  onSelectHost,
  onSelectRecipe,
  cloudSelected,
  onSelectCloud
}: {
  rows: readonly RunTargetRowModel[]
  armedKey: string | null
  listId: string
  selectedHostId: string | null
  selectedRecipeId: string | null
  matchedRecipes: readonly EphemeralVmRecipeOption[]
  recipesOpen: boolean
  onArm: (key: string, submenu: 'recipes' | null) => void
  onRecipesOpenChange: (open: boolean) => void
  onSelectHost: (option: RunTargetHostOption) => void
  onSelectRecipe: (recipeId: string) => void
  cloudSelected: boolean
  onSelectCloud: () => void
}): React.JSX.Element {
  const labelCounts = new Map<string, number>()
  for (const row of rows) {
    if (row.kind === 'host') {
      labelCounts.set(row.option.label, (labelCounts.get(row.option.label) ?? 0) + 1)
    }
  }

  return (
    <>
      {rows.map((row) => {
        if (row.kind === 'add-host' || row.kind === 'manage-hosts') {
          return null
        }
        const armed = armedKey === row.key
        const optionId = armed ? `${listId}-armed` : undefined
        if (row.kind === 'host') {
          const { option } = row
          const select = () => onSelectHost(option)
          return (
            <RunTargetRow
              key={row.key}
              icon={option.icon ?? <HostRowIcon hostId={option.hostId} />}
              label={option.label}
              detail={option.detail}
              description={option.description}
              armed={armed}
              current={option.id === selectedHostId}
              dimmed={!option.available}
              disabled={!option.onSelect && !option.trailing}
              stacked={(labelCounts.get(option.label) ?? 0) > 1}
              optionId={optionId}
              onArm={() => onArm(row.key, null)}
              onCommit={select}
              trailing={option.trailing?.(select)}
            />
          )
        }
        if (row.kind === 'cloud') {
          return (
            <RunTargetRow
              key={row.key}
              icon={<Cloud className="size-3.5 text-muted-foreground" />}
              label={CLOUD_RUN_TARGET_LABEL}
              detail=""
              armed={armed}
              current={cloudSelected}
              optionId={optionId}
              onArm={() => onArm(row.key, null)}
              onCommit={onSelectCloud}
            />
          )
        }
        return (
          <RecipesSubmenuRow
            key={row.key}
            open={recipesOpen}
            onOpenChange={onRecipesOpenChange}
            armed={armed}
            optionId={optionId}
            recipes={matchedRecipes}
            selectedRecipeId={selectedRecipeId}
            onArm={() => onArm(row.key, 'recipes')}
            onSelectRecipe={onSelectRecipe}
          />
        )
      })}
    </>
  )
}
