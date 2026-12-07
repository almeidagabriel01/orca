import React, { useMemo, useRef, useState, type ReactNode } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Modifier
} from '@dnd-kit/core'
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { GripVertical } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { moveUsageKeyByOffset, reorderUsageKeys } from '../composition/status-bar-usage-order'

const verticalPointerOptions = { activationConstraint: { distance: 4 } }
const horizontalPointerOptions = { activationConstraint: { distance: 6 } }
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 })
const horizontalOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 })
const VERTICAL_MODIFIERS = [verticalOnly]
const HORIZONTAL_MODIFIERS = [horizontalOnly]

export type UsageRowReorderControl = {
  grip: ReactNode
  dragging: boolean
}

export function SortableUsageRosterList({
  keys,
  onReorder,
  onMoveByOffset,
  renderItem
}: {
  keys: readonly string[]
  onReorder: (fromKey: string, toKey: string) => void
  onMoveByOffset: (key: string, delta: -1 | 1) => void
  renderItem: (key: string, index: number, control?: UsageRowReorderControl) => ReactNode
}): React.JSX.Element {
  const sensors = useSensors(useSensor(PointerSensor, verticalPointerOptions))
  const t = useTranslate()
  const hint = t(
    'components.status-bar.usage.order.reorderRowHint',
    'Drag to reorder, or press Alt+Up / Alt+Down'
  )
  const accessibility = useMemo(() => ({ screenReaderInstructions: { draggable: hint } }), [hint])
  const [drag, setDrag] = useState<{ from: string; over: string } | null>(null)
  const fromIndex = drag ? keys.indexOf(drag.from) : -1
  const overIndex = drag ? keys.indexOf(drag.over) : -1
  const sortable = keys.length > 1

  if (!sortable) {
    return <>{keys.map((key, index) => renderItem(key, index))}</>
  }

  return (
    <DndContext
      sensors={sensors}
      accessibility={accessibility}
      collisionDetection={closestCenter}
      modifiers={VERTICAL_MODIFIERS}
      onDragStart={({ active }) => {
        const id = String(active.id)
        setDrag({ from: id, over: id })
      }}
      onDragOver={({ active, over }) => {
        setDrag(over ? { from: String(active.id), over: String(over.id) } : null)
      }}
      onDragCancel={() => setDrag(null)}
      onDragEnd={({ active, over }) => {
        setDrag(null)
        if (over && active.id !== over.id) {
          onReorder(String(active.id), String(over.id))
        }
      }}
    >
      <SortableContext items={[...keys]} strategy={verticalListSortingStrategy}>
        {keys.map((key, index) => (
          <SortableUsageRosterRow
            key={key}
            orderKey={key}
            index={index}
            hint={hint}
            insertion={
              key === drag?.over && fromIndex !== overIndex
                ? fromIndex < overIndex
                  ? 'after'
                  : 'before'
                : undefined
            }
            onMoveByOffset={onMoveByOffset}
            renderItem={renderItem}
          />
        ))}
      </SortableContext>
    </DndContext>
  )
}

function SortableUsageRosterRow({
  orderKey,
  index,
  hint,
  insertion,
  onMoveByOffset,
  renderItem
}: {
  orderKey: string
  index: number
  hint: string
  insertion?: 'before' | 'after'
  onMoveByOffset: (key: string, delta: -1 | 1) => void
  renderItem: (key: string, index: number, control?: UsageRowReorderControl) => ReactNode
}): React.JSX.Element {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: orderKey })

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      onMoveByOffset(orderKey, event.key === 'ArrowUp' ? -1 : 1)
    }
  }

  const grip = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={hint}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown ArrowUp ArrowDown"
      title={hint}
      data-usage-reorder-grip=""
      onClick={(event) => event.stopPropagation()}
      onKeyDown={handleKeyDown}
      className="-ml-1.5 -mr-1 flex h-4 w-3 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted-foreground/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring active:cursor-grabbing"
    >
      <GripVertical className="size-3" aria-hidden="true" />
    </button>
  )

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined,
        transition,
        zIndex: isDragging ? 10 : undefined
      }}
      className={cn(
        'relative',
        isDragging && 'opacity-80',
        insertion === 'before' &&
          'before:absolute before:inset-x-2 before:top-0 before:h-0.5 before:rounded-full before:bg-primary',
        insertion === 'after' &&
          'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
      )}
    >
      {renderItem(orderKey, index, { grip, dragging: isDragging })}
    </div>
  )
}

export function SortableUsageChipStrip({
  keys,
  onReorder,
  onMoveByOffset,
  onDragStateChange,
  renderChip
}: {
  keys: readonly string[]
  onReorder: (fromKey: string, toKey: string) => void
  onMoveByOffset: (key: string, delta: -1 | 1) => void
  onDragStateChange?: (dragging: boolean) => void
  renderChip: (key: string, index: number) => ReactNode
}): React.JSX.Element {
  const sensors = useSensors(useSensor(PointerSensor, horizontalPointerOptions))
  const t = useTranslate()
  const hint = t(
    'components.status-bar.usage.order.reorderChipHint',
    'Drag to reorder, or press Alt+Left / Alt+Right'
  )
  const accessibility = useMemo(() => ({ screenReaderInstructions: { draggable: hint } }), [hint])

  if (keys.length <= 1) {
    return <>{keys.map((key, index) => renderChip(key, index))}</>
  }

  return (
    <DndContext
      sensors={sensors}
      accessibility={accessibility}
      collisionDetection={closestCenter}
      modifiers={HORIZONTAL_MODIFIERS}
      onDragStart={() => onDragStateChange?.(true)}
      onDragCancel={() => onDragStateChange?.(false)}
      onDragEnd={({ active, over }) => {
        onDragStateChange?.(false)
        if (over && active.id !== over.id) {
          onReorder(String(active.id), String(over.id))
        }
      }}
    >
      <SortableContext items={[...keys]} strategy={horizontalListSortingStrategy}>
        {keys.map((key, index) => (
          <SortableUsageChipItem
            key={key}
            orderKey={key}
            index={index}
            hint={hint}
            onMoveByOffset={onMoveByOffset}
            renderChip={renderChip}
          />
        ))}
      </SortableContext>
    </DndContext>
  )
}

function SortableUsageChipItem({
  orderKey,
  index,
  hint,
  onMoveByOffset,
  renderChip
}: {
  orderKey: string
  index: number
  hint: string
  onMoveByOffset: (key: string, delta: -1 | 1) => void
  renderChip: (key: string, index: number) => ReactNode
}): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: orderKey
  })

  const handleKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>): void => {
    if (!event.altKey) {
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      onMoveByOffset(orderKey, -1)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      onMoveByOffset(orderKey, 1)
    }
  }

  return (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={hint}
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
      data-usage-sortable-chip={orderKey}
      onKeyDown={handleKeyDown}
      style={{
        transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
        transition,
        zIndex: isDragging ? 10 : undefined
      }}
      className={cn(
        'inline-flex shrink-0 touch-none items-center rounded-sm',
        isDragging && 'cursor-grabbing opacity-75'
      )}
    >
      {renderChip(orderKey, index)}
    </span>
  )
}

export function useUsageChipStripReorder({
  allKeys,
  savedOrder,
  onOrderChange,
  menuOpen,
  onMenuOpenChange
}: {
  allKeys: readonly string[]
  savedOrder: readonly string[]
  onOrderChange: (order: string[]) => void
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
}) {
  const isDraggingRef = useRef(false)
  const suppressClickRef = useRef(false)
  const onDragStateChange = (dragging: boolean): void => {
    if (dragging) {
      isDraggingRef.current = true
      return
    }
    if (isDraggingRef.current) {
      isDraggingRef.current = false
      suppressClickRef.current = true
      setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
    }
  }
  const onReorder = (fromKey: string, toKey: string): void => {
    const next = reorderUsageKeys(allKeys, fromKey, toKey, savedOrder)
    if (next) {
      onOrderChange(next)
    }
  }
  const onMoveByOffset = (key: string, delta: -1 | 1): void => {
    const next = moveUsageKeyByOffset(allKeys, key, delta, savedOrder)
    if (next) {
      onOrderChange(next)
    }
  }
  const triggerProps = {
    onPointerDown: (event: React.PointerEvent) => event.preventDefault(),
    onClick: () => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false
        return
      }
      onMenuOpenChange(!menuOpen)
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        onMenuOpenChange(!menuOpen)
      }
    }
  }
  return { onDragStateChange, onReorder, onMoveByOffset, triggerProps }
}
