import { Array, Effect, Match, Option, Schema, String, pipe } from 'effect'
import { Command, Submodel, Update } from 'foldkit'
import type { Html, HtmlBuilder } from 'foldkit/html'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import * as Api from './api.js'
import { attempt } from './attempt'
import {
  COLUMNS,
  Card,
  type CardsByColumn,
  Column,
  Item,
  PendingWrite,
  appendCard,
  applyWriteToCards,
  applyWriteToItems,
  byColumn,
  columnName,
  countDone,
  findCard,
  modifyCard,
  neighbourColumn,
  placeCard,
  removeCard,
} from './domain'

// CONSTANT

export const DOING_LIMIT = 3

// MODEL

export const ColumnState = defineTaggedUnion({
  ColumnLoading: {},
  ColumnFailed: { error: Schema.String },
  ColumnLoaded: { cards: Schema.Array(Card) },
})
export type ColumnState = typeof ColumnState.Type

export const ColumnSlot = Schema.Struct({
  state: ColumnState,
  requestId: Schema.Number,
  lastConfirmedOpId: Schema.Number,
})
export type ColumnSlot = typeof ColumnSlot.Type

export const Columns = Schema.Struct({
  todo: ColumnSlot,
  doing: ColumnSlot,
  done: ColumnSlot,
})
export type Columns = typeof Columns.Type

export const ChecklistState = defineTaggedUnion({
  ChecklistLoading: {},
  ChecklistFailed: { error: Schema.String },
  ChecklistLoaded: { items: Schema.Array(Item) },
})
export type ChecklistState = typeof ChecklistState.Type

export const Selection = defineTaggedUnion({
  NoSelection: {},
  Selected: {
    cardId: Schema.Number,
    titleInput: Schema.String,
    itemInput: Schema.String,
    maybeRenameError: Schema.Option(Schema.String),
    maybeItemError: Schema.Option(Schema.String),
    checklist: ChecklistState,
    checklistRequestId: Schema.Number,
    checklistLastConfirmedOpId: Schema.Number,
  },
})
export type Selection = typeof Selection.Type
type Selected = Extract<Selection, { _tag: 'Selected' }>

export const Confirmation = Schema.Struct({
  key: Schema.String,
  opId: Schema.Number,
})

export const Model = Schema.Struct({
  columns: Columns,
  pending: Schema.Array(PendingWrite),
  confirmations: Schema.Array(Confirmation),
  nextId: Schema.Number,
  newCardInput: Schema.String,
  maybeMoveError: Schema.Option(Schema.String),
  maybeAddError: Schema.Option(Schema.String),
  maybeArchiveError: Schema.Option(Schema.String),
  selection: Selection,
})
export type Model = typeof Model.Type

export const Direction = Schema.Literals(['left', 'right', 'up', 'down'])
export type Direction = typeof Direction.Type

// MESSAGE

export const Message = defineMessageUnion({
  ClickedCard: { cardId: Schema.Number },
  ClickedMove: { cardId: Schema.Number, direction: Direction },
  ClickedRetry: { column: Column },
  UpdatedNewCardInput: { value: Schema.String },
  ClickedAddCard: {},
  UpdatedTitleInput: { value: Schema.String },
  ClickedRename: {},
  ClickedArchive: {},
  ClickedToggle: { itemId: Schema.Number },
  UpdatedItemInput: { value: Schema.String },
  ClickedAddItem: {},
  SucceededFetchCards: {
    column: Column,
    requestId: Schema.Number,
    cards: Schema.Array(Card),
  },
  FailedFetchCards: {
    column: Column,
    requestId: Schema.Number,
    error: Schema.String,
  },
  SucceededFetchChecklist: {
    cardId: Schema.Number,
    requestId: Schema.Number,
    items: Schema.Array(Item),
  },
  FailedFetchChecklist: {
    cardId: Schema.Number,
    requestId: Schema.Number,
    error: Schema.String,
  },
  SucceededMoveCard: { opId: Schema.Number },
  FailedMoveCard: { opId: Schema.Number, error: Schema.String },
  SucceededRenameCard: { opId: Schema.Number, title: Schema.String },
  FailedRenameCard: { opId: Schema.Number, error: Schema.String },
  SucceededAddCard: {
    opId: Schema.Number,
    id: Schema.Number,
    title: Schema.String,
  },
  FailedAddCard: { opId: Schema.Number, error: Schema.String },
  SucceededArchiveCard: { opId: Schema.Number },
  FailedArchiveCard: { opId: Schema.Number, error: Schema.String },
  SucceededToggleItem: { opId: Schema.Number, done: Schema.Boolean },
  FailedToggleItem: { opId: Schema.Number, error: Schema.String },
  SucceededAddItem: { opId: Schema.Number, item: Item },
  FailedAddItem: { opId: Schema.Number, error: Schema.String },
})
export type Message = typeof Message.Type

// COMMAND

const toCard = (card: Api.Card): Card => ({
  id: card.id,
  title: card.title,
  done: card.done,
  total: card.total,
})

const toItem = (item: Api.Item): Item => ({
  id: item.id,
  text: item.text,
  done: item.done,
})

export const FetchCards = Command.define('FetchCards', {
  args: { column: Column, requestId: Schema.Number },
  messages: [Message.SucceededFetchCards, Message.FailedFetchCards],
  execute: ({ column, requestId }) =>
    attempt(() => Api.fetchCards(column)).pipe(
      Effect.map(cards =>
        Message.SucceededFetchCards({
          column,
          requestId,
          cards: Array.map(cards, toCard),
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedFetchCards({ column, requestId, error })),
      ),
    ),
})

export const FetchChecklist = Command.define('FetchChecklist', {
  args: { cardId: Schema.Number, requestId: Schema.Number },
  messages: [Message.SucceededFetchChecklist, Message.FailedFetchChecklist],
  execute: ({ cardId, requestId }) =>
    attempt(() => Api.fetchChecklist(cardId)).pipe(
      Effect.map(items =>
        Message.SucceededFetchChecklist({
          cardId,
          requestId,
          items: Array.map(items, toItem),
        }),
      ),
      Effect.catch(error =>
        Effect.succeed(
          Message.FailedFetchChecklist({ cardId, requestId, error }),
        ),
      ),
    ),
})

export const MoveCard = Command.define('MoveCard', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    column: Column,
    index: Schema.Number,
  },
  messages: [Message.SucceededMoveCard, Message.FailedMoveCard],
  execute: ({ opId, cardId, column, index }) =>
    attempt(() => Api.moveCard(cardId, column, index)).pipe(
      Effect.as(Message.SucceededMoveCard({ opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedMoveCard({ opId, error })),
      ),
    ),
})

export const RenameCard = Command.define('RenameCard', {
  args: { opId: Schema.Number, cardId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededRenameCard, Message.FailedRenameCard],
  execute: ({ opId, cardId, title }) =>
    attempt(() => Api.renameCard(cardId, title)).pipe(
      Effect.map(renamed =>
        Message.SucceededRenameCard({ opId, title: renamed.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedRenameCard({ opId, error })),
      ),
    ),
})

export const AddCard = Command.define('AddCard', {
  args: { opId: Schema.Number, title: Schema.String },
  messages: [Message.SucceededAddCard, Message.FailedAddCard],
  execute: ({ opId, title }) =>
    attempt(() => Api.addCard('todo', title)).pipe(
      Effect.map(added =>
        Message.SucceededAddCard({ opId, id: added.id, title: added.title }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddCard({ opId, error })),
      ),
    ),
})

export const ArchiveCard = Command.define('ArchiveCard', {
  args: { opId: Schema.Number, cardId: Schema.Number },
  messages: [Message.SucceededArchiveCard, Message.FailedArchiveCard],
  execute: ({ opId, cardId }) =>
    attempt(() => Api.archiveCard(cardId)).pipe(
      Effect.as(Message.SucceededArchiveCard({ opId })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedArchiveCard({ opId, error })),
      ),
    ),
})

export const ToggleItem = Command.define('ToggleItem', {
  args: {
    opId: Schema.Number,
    cardId: Schema.Number,
    itemId: Schema.Number,
    done: Schema.Boolean,
  },
  messages: [Message.SucceededToggleItem, Message.FailedToggleItem],
  execute: ({ opId, cardId, itemId, done }) =>
    attempt(() => Api.toggleItem(cardId, itemId, done)).pipe(
      Effect.map(toggled =>
        Message.SucceededToggleItem({ opId, done: toggled.done }),
      ),
      Effect.catch(error =>
        Effect.succeed(Message.FailedToggleItem({ opId, error })),
      ),
    ),
})

export const AddItem = Command.define('AddItem', {
  args: { opId: Schema.Number, cardId: Schema.Number, text: Schema.String },
  messages: [Message.SucceededAddItem, Message.FailedAddItem],
  execute: ({ opId, cardId, text }) =>
    attempt(() => Api.addItem(cardId, text)).pipe(
      Effect.map(item => Message.SucceededAddItem({ opId, item: toItem(item) })),
      Effect.catch(error =>
        Effect.succeed(Message.FailedAddItem({ opId, error })),
      ),
    ),
})

// DERIVED STATE

const loadedCards = (
  slot: ColumnSlot,
): Option.Option<ReadonlyArray<Card>> =>
  ColumnState.match(slot.state, {
    ColumnLoading: () => Option.none(),
    ColumnFailed: () => Option.none(),
    ColumnLoaded: ({ cards }) => Option.some(cards),
  })

const baseCards = (model: Model): CardsByColumn =>
  byColumn(column => loadedCards(model.columns[column]))

export type AddingItem = Readonly<{ opId: number; text: string }>

export type ShownChecklist = Readonly<{
  cardId: number
  items: ReadonlyArray<Item>
  adding: ReadonlyArray<AddingItem>
}>

const addingItemsFor = (
  pending: ReadonlyArray<PendingWrite>,
  cardId: number,
): ReadonlyArray<AddingItem> =>
  Array.getSomes(
    Array.map(pending, write =>
      Match.value(write).pipe(
        Match.tag('PendingAddItem', addItem =>
          addItem.cardId === cardId
            ? Option.some({ opId: addItem.opId, text: addItem.text })
            : Option.none(),
        ),
        Match.orElse(() => Option.none()),
      ),
    ),
  )

export const shownChecklist = (
  model: Model,
): Option.Option<ShownChecklist> =>
  Selection.match(model.selection, {
    NoSelection: () => Option.none(),
    Selected: ({ cardId, checklist }) =>
      ChecklistState.match(checklist, {
        ChecklistLoading: () => Option.none(),
        ChecklistFailed: () => Option.none(),
        ChecklistLoaded: ({ items }) =>
          Option.some({
            cardId,
            items: Array.reduce(model.pending, items, (shownItems, write) =>
              applyWriteToItems(shownItems, cardId, write),
            ),
            adding: addingItemsFor(model.pending, cardId),
          }),
      }),
  })

export const shownCards = (model: Model): CardsByColumn => {
  const withWrites = Array.reduce(
    model.pending,
    baseCards(model),
    applyWriteToCards,
  )
  return Option.match(shownChecklist(model), {
    onNone: () => withWrites,
    onSome: ({ cardId, items, adding }) =>
      modifyCard(withWrites, cardId, card =>
        modifyFields(card, {
          done: () => countDone(items),
          total: () => items.length + adding.length,
        }),
      ),
  })
}

export type AddingCard = Readonly<{ opId: number; title: string }>

export const addingCards = (model: Model): ReadonlyArray<AddingCard> =>
  Array.getSomes(
    Array.map(model.pending, write =>
      Match.value(write).pipe(
        Match.tag('PendingAddCard', ({ opId, title }) =>
          Option.some({ opId, title }),
        ),
        Match.orElse(() => Option.none()),
      ),
    ),
  )

const doingCount = (cards: CardsByColumn): Option.Option<number> =>
  Option.map(cards.doing, doing => doing.length)

const isDoingFull = (cards: CardsByColumn): boolean =>
  Option.match(doingCount(cards), {
    onNone: () => true,
    onSome: count => count >= DOING_LIMIT,
  })

type MoveTarget = Readonly<{ column: Column; index: number }>

const moveTarget = (
  cards: CardsByColumn,
  cardId: number,
  direction: Direction,
): Option.Option<MoveTarget> =>
  Option.flatMap(findCard(cards, cardId), ({ column, index }) => {
    const columnLength = Option.match(cards[column], {
      onNone: () => 0,
      onSome: columnCards => columnCards.length,
    })
    const toNeighbour = (offset: number): Option.Option<MoveTarget> =>
      Option.flatMap(neighbourColumn(column, offset), target =>
        Option.map(cards[target], targetCards => ({
          column: target,
          index: targetCards.length,
        })),
      )
    return Match.value(direction).pipe(
      Match.when('left', () => toNeighbour(-1)),
      Match.when('right', () => toNeighbour(1)),
      Match.when('up', () =>
        index > 0 ? Option.some({ column, index: index - 1 }) : Option.none(),
      ),
      Match.when('down', () =>
        index < columnLength - 1
          ? Option.some({ column, index: index + 1 })
          : Option.none(),
      ),
      Match.exhaustive,
    )
  })

const isMoveAllowed = (
  cards: CardsByColumn,
  target: MoveTarget,
  fromColumn: Column,
): boolean =>
  target.column !== 'doing' || fromColumn === 'doing' || !isDoingFull(cards)

// UPDATE

export type UpdateReturn = Update.Return<Model, Message>
type Step = Update.Step<Model, Message>

const keepModel: Step = model => ({ model })

const modifySlot = (
  model: Model,
  column: Column,
  f: (slot: ColumnSlot) => ColumnSlot,
): Model =>
  modifyFields(model, {
    columns: columns =>
      modifyFields(columns, {
        todo: slot => (column === 'todo' ? f(slot) : slot),
        doing: slot => (column === 'doing' ? f(slot) : slot),
        done: slot => (column === 'done' ? f(slot) : slot),
      }),
  })

const withLoadedCards = (
  slot: ColumnSlot,
  maybeCards: Option.Option<ReadonlyArray<Card>>,
): ColumnSlot =>
  ColumnState.match(slot.state, {
    ColumnLoading: () => slot,
    ColumnFailed: () => slot,
    ColumnLoaded: () =>
      Option.match(maybeCards, {
        onNone: () => slot,
        onSome: cards =>
          modifyFields(slot, {
            state: () => ColumnState.ColumnLoaded({ cards }),
          }),
      }),
  })

const modifyBaseCards =
  (f: (cards: CardsByColumn) => CardsByColumn): Step =>
  model => {
    const nextCards = f(baseCards(model))
    return {
      model: modifyFields(model, {
        columns: columns =>
          modifyFields(columns, {
            todo: slot => withLoadedCards(slot, nextCards.todo),
            doing: slot => withLoadedCards(slot, nextCards.doing),
            done: slot => withLoadedCards(slot, nextCards.done),
          }),
      }),
    }
  }

const sendColumnRequest =
  (column: Column): Step =>
  model => {
    const requestId = model.nextId
    return {
      model: modifySlot(
        modifyFields(model, { nextId: nextId => nextId + 1 }),
        column,
        slot => modifyFields(slot, { requestId: () => requestId }),
      ),
      commands: [FetchCards({ column, requestId })],
    }
  }

const loadColumn =
  (column: Column): Step =>
  model =>
    sendColumnRequest(column)(
      modifySlot(model, column, slot =>
        modifyFields(slot, { state: () => ColumnState.ColumnLoading() }),
      ),
    )

const refreshColumn =
  (column: Column): Step =>
  model =>
    ColumnState.match(model.columns[column].state, {
      ColumnLoading: () => ({ model }),
      ColumnFailed: () => ({ model }),
      ColumnLoaded: () => sendColumnRequest(column)(model),
    })

const refreshColumns = (columns: ReadonlyArray<Column>): ReadonlyArray<Step> =>
  Array.map(Array.dedupe(columns), refreshColumn)

const noteConfirmedInColumns =
  (columns: ReadonlyArray<Column>, opId: number): Step =>
  model => ({
    model: Array.reduce(columns, model, (current, column) =>
      modifySlot(current, column, slot =>
        modifyFields(slot, {
          lastConfirmedOpId: lastOpId => Math.max(lastOpId, opId),
        }),
      ),
    ),
  })

const modifySelected =
  (f: (selected: Selected) => Selected): Step =>
  model => ({
    model: modifyFields(model, {
      selection: selection =>
        Selection.match(selection, {
          NoSelection: () => selection,
          Selected: selected => f(selected),
        }),
    }),
  })

const modifySelectedCard = (
  cardId: number,
  f: (selected: Selected) => Selected,
): Step =>
  modifySelected(selected => (selected.cardId === cardId ? f(selected) : selected))

const modifyBaseItems = (
  cardId: number,
  f: (items: ReadonlyArray<Item>) => ReadonlyArray<Item>,
): Step =>
  modifySelectedCard(cardId, selected =>
    modifyFields(selected, {
      checklist: checklist =>
        ChecklistState.match(checklist, {
          ChecklistLoading: () => checklist,
          ChecklistFailed: () => checklist,
          ChecklistLoaded: ({ items }) =>
            ChecklistState.ChecklistLoaded({ items: f(items) }),
        }),
    }),
  )

const baseItems = (
  model: Model,
  cardId: number,
): Option.Option<ReadonlyArray<Item>> =>
  Selection.match(model.selection, {
    NoSelection: () => Option.none(),
    Selected: selected =>
      selected.cardId === cardId
        ? ChecklistState.match(selected.checklist, {
            ChecklistLoading: () => Option.none(),
            ChecklistFailed: () => Option.none(),
            ChecklistLoaded: ({ items }) => Option.some(items),
          })
        : Option.none(),
  })

const sendChecklistRequest = (cardId: number): Step => model => {
  const requestId = model.nextId
  return {
    model: modifyFields(model, { nextId: nextId => nextId + 1 }),
    commands: [FetchChecklist({ cardId, requestId })],
  }
}

const reaskChecklist =
  (cardId: number): Step =>
  model => {
    const requestId = model.nextId
    const reask = modifySelectedCard(cardId, selected =>
      modifyFields(selected, { checklistRequestId: () => requestId }),
    )(model)
    return sendChecklistRequest(cardId)(reask.model)
  }

const refreshChecklist =
  (cardId: number): Step =>
  model =>
    Option.match(baseItems(model, cardId), {
      onNone: () => ({ model }),
      onSome: () => reaskChecklist(cardId)(model),
    })

const noteChecklistConfirmed = (cardId: number, opId: number): Step =>
  modifySelectedCard(cardId, selected =>
    modifyFields(selected, {
      checklistLastConfirmedOpId: lastOpId => Math.max(lastOpId, opId),
    }),
  )

const removeWrite =
  (opId: number): Step =>
  model => ({
    model: modifyFields(model, {
      pending: pending => Array.filter(pending, write => write.opId !== opId),
    }),
  })

const isSuperseded = (model: Model, key: string, opId: number): boolean =>
  Array.some(
    model.confirmations,
    confirmation => confirmation.key === key && confirmation.opId > opId,
  )

const recordConfirmation =
  (key: string, opId: number): Step =>
  model => ({
    model: isSuperseded(model, key, opId)
      ? model
      : modifyFields(model, {
          confirmations: confirmations =>
            Array.append(
              Array.filter(confirmations, confirmation => confirmation.key !== key),
              { key, opId },
            ),
        }),
  })

const findWrite = <Tag extends PendingWrite['_tag']>(
  model: Model,
  tag: Tag,
  opId: number,
): Option.Option<Extract<PendingWrite, { _tag: Tag }>> =>
  Array.findFirst(
    model.pending,
    (write): write is Extract<PendingWrite, { _tag: Tag }> =>
      write._tag === tag && write.opId === opId,
  )

const baseColumnsOf = (model: Model, cardId: number): ReadonlyArray<Column> =>
  Option.match(findCard(baseCards(model), cardId), {
    onNone: () => [],
    onSome: ({ column }) => [column],
  })

const addWrite =
  (write: PendingWrite): Step =>
  model => ({
    model: modifyFields(model, {
      pending: pending => Array.append(pending, write),
      nextId: nextId => nextId + 1,
    }),
  })

const selectedOnBoard = (model: Model): Option.Option<Selected> =>
  Selection.match(model.selection, {
    NoSelection: () => Option.none(),
    Selected: selected =>
      Option.isSome(findCard(shownCards(model), selected.cardId))
        ? Option.some(selected)
        : Option.none(),
  })

const handleWrite = <Tag extends PendingWrite['_tag']>(
  model: Model,
  tag: Tag,
  opId: number,
  f: (write: Extract<PendingWrite, { _tag: Tag }>) => ReadonlyArray<Step>,
): UpdateReturn =>
  Option.match(findWrite(model, tag, opId), {
    onNone: () => ({ model }),
    onSome: write => Update.combine(model, [removeWrite(opId), ...f(write)]),
  })

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    ClickedCard: ({ cardId }) => {
      const isAlreadySelected = Selection.match(model.selection, {
        NoSelection: () => false,
        Selected: selected => selected.cardId === cardId,
      })
      if (isAlreadySelected) {
        return { model }
      }
      const requestId = model.nextId
      return {
        model: modifyFields(model, {
          nextId: nextId => nextId + 1,
          selection: () =>
            Selection.Selected({
              cardId,
              titleInput: '',
              itemInput: '',
              maybeRenameError: Option.none(),
              maybeItemError: Option.none(),
              checklist: ChecklistState.ChecklistLoading(),
              checklistRequestId: requestId,
              checklistLastConfirmedOpId: -1,
            }),
        }),
        commands: [FetchChecklist({ cardId, requestId })],
      }
    },

    ClickedMove: ({ cardId, direction }) => {
      const cards = shownCards(model)
      return Option.match(
        Option.flatMap(findCard(cards, cardId), from =>
          Option.filter(moveTarget(cards, cardId, direction), target =>
            isMoveAllowed(cards, target, from.column),
          ),
        ),
        {
          onNone: () => ({ model }),
          onSome: ({ column, index }) => {
            const opId = model.nextId
            const added = addWrite(
              PendingWrite.PendingMove({ opId, cardId, column, index }),
            )(model)
            return {
              model: modifyFields(added.model, {
                maybeMoveError: () => Option.none(),
              }),
              commands: [MoveCard({ opId, cardId, column, index })],
            }
          },
        },
      )
    },

    ClickedRetry: ({ column }) =>
      ColumnState.match(model.columns[column].state, {
        ColumnLoading: () => ({ model }),
        ColumnLoaded: () => ({ model }),
        ColumnFailed: () => loadColumn(column)(model),
      }),

    UpdatedNewCardInput: ({ value }) => ({
      model: modifyFields(model, { newCardInput: () => value }),
    }),

    ClickedAddCard: () => {
      const title = String.trim(model.newCardInput)
      if (String.isEmpty(title) || Option.isNone(baseCards(model).todo)) {
        return { model }
      }
      const opId = model.nextId
      const added = addWrite(PendingWrite.PendingAddCard({ opId, title }))(
        model,
      )
      return {
        model: modifyFields(added.model, {
          newCardInput: () => '',
          maybeAddError: () => Option.none(),
        }),
        commands: [AddCard({ opId, title })],
      }
    },

    UpdatedTitleInput: ({ value }) =>
      modifySelected(selected =>
        modifyFields(selected, { titleInput: () => value }),
      )(model),

    ClickedRename: () =>
      Option.match(selectedOnBoard(model), {
        onNone: () => ({ model }),
        onSome: ({ cardId, titleInput }) => {
          const title = String.trim(titleInput)
          if (String.isEmpty(title)) {
            return { model }
          }
          const opId = model.nextId
          const renamed = Update.combine(model, [
            addWrite(PendingWrite.PendingRename({ opId, cardId, title })),
            modifySelected(selected =>
              modifyFields(selected, { maybeRenameError: () => Option.none() }),
            ),
          ])
          return {
            model: renamed.model,
            commands: [RenameCard({ opId, cardId, title })],
          }
        },
      }),

    ClickedArchive: () =>
      Option.match(selectedOnBoard(model), {
        onNone: () => ({ model }),
        onSome: ({ cardId }) => {
          const opId = model.nextId
          const archived = addWrite(
            PendingWrite.PendingArchive({ opId, cardId }),
          )(model)
          return {
            model: modifyFields(archived.model, {
              selection: () => Selection.NoSelection(),
              maybeArchiveError: () => Option.none(),
            }),
            commands: [ArchiveCard({ opId, cardId })],
          }
        },
      }),

    ClickedToggle: ({ itemId }) =>
      Option.match(
        Option.flatMap(shownChecklist(model), ({ cardId, items }) =>
          pipe(
            Array.findFirst(items, item => item.id === itemId),
            Option.map(item => ({ cardId, item })),
          ),
        ),
        {
          onNone: () => ({ model }),
          onSome: ({ cardId, item }) => {
            const opId = model.nextId
            const done = !item.done
            const toggled = Update.combine(model, [
              addWrite(
                PendingWrite.PendingToggle({ opId, cardId, itemId, done }),
              ),
              modifySelected(selected =>
                modifyFields(selected, { maybeItemError: () => Option.none() }),
              ),
            ])
            return {
              model: toggled.model,
              commands: [ToggleItem({ opId, cardId, itemId, done })],
            }
          },
        },
      ),

    UpdatedItemInput: ({ value }) =>
      modifySelected(selected =>
        modifyFields(selected, { itemInput: () => value }),
      )(model),

    ClickedAddItem: () =>
      Option.match(
        Option.flatMap(selectedOnBoard(model), selected =>
          Option.map(baseItems(model, selected.cardId), () => selected),
        ),
        {
          onNone: () => ({ model }),
          onSome: ({ cardId, itemInput }) => {
            const text = String.trim(itemInput)
            if (String.isEmpty(text)) {
              return { model }
            }
            const opId = model.nextId
            const added = Update.combine(model, [
              addWrite(PendingWrite.PendingAddItem({ opId, cardId, text })),
              modifySelected(selected =>
                modifyFields(selected, {
                  itemInput: () => '',
                  maybeItemError: () => Option.none(),
                }),
              ),
            ])
            return {
              model: added.model,
              commands: [AddItem({ opId, cardId, text })],
            }
          },
        },
      ),

    SucceededFetchCards: ({ column, requestId, cards }) => {
      const slot = model.columns[column]
      if (requestId !== slot.requestId) {
        return { model }
      }
      if (slot.lastConfirmedOpId > requestId) {
        return sendColumnRequest(column)(model)
      }
      return {
        model: modifySlot(model, column, current =>
          modifyFields(current, {
            state: () => ColumnState.ColumnLoaded({ cards }),
          }),
        ),
      }
    },

    FailedFetchCards: ({ column, requestId, error }) => {
      const slot = model.columns[column]
      if (requestId !== slot.requestId) {
        return { model }
      }
      return ColumnState.match(slot.state, {
        ColumnLoaded: () => ({ model }),
        ColumnLoading: () => ({
          model: modifySlot(model, column, current =>
            modifyFields(current, {
              state: () => ColumnState.ColumnFailed({ error }),
            }),
          ),
        }),
        ColumnFailed: () => ({ model }),
      })
    },

    SucceededFetchChecklist: ({ cardId, requestId, items }) =>
      Selection.match(model.selection, {
        NoSelection: () => ({ model }),
        Selected: selected => {
          if (
            selected.cardId !== cardId ||
            selected.checklistRequestId !== requestId
          ) {
            return { model }
          }
          if (selected.checklistLastConfirmedOpId > requestId) {
            return reaskChecklist(cardId)(model)
          }
          return modifySelected(current =>
            modifyFields(current, {
              checklist: () => ChecklistState.ChecklistLoaded({ items }),
            }),
          )(model)
        },
      }),

    FailedFetchChecklist: ({ cardId, requestId, error }) =>
      Selection.match(model.selection, {
        NoSelection: () => ({ model }),
        Selected: selected => {
          if (
            selected.cardId !== cardId ||
            selected.checklistRequestId !== requestId
          ) {
            return { model }
          }
          return ChecklistState.match(selected.checklist, {
            ChecklistLoaded: () => ({ model }),
            ChecklistFailed: () => ({ model }),
            ChecklistLoading: () =>
              modifySelected(current =>
                modifyFields(current, {
                  checklist: () => ChecklistState.ChecklistFailed({ error }),
                }),
              )(model),
          })
        },
      }),

    SucceededMoveCard: ({ opId }) =>
      handleWrite(model, 'PendingMove', opId, ({ cardId, column, index }) => {
        const key = `move:${cardId}`
        return [
          isSuperseded(model, key, opId)
            ? keepModel
            : modifyBaseCards(cards => placeCard(cards, cardId, column, index)),
          recordConfirmation(key, opId),
          noteConfirmedInColumns(
            [...baseColumnsOf(model, cardId), column],
            opId,
          ),
        ]
      }),

    FailedMoveCard: ({ opId, error }) =>
      handleWrite(model, 'PendingMove', opId, ({ cardId, column }) => [
        stepModel => ({
          model: modifyFields(stepModel, {
            maybeMoveError: () => Option.some(error),
          }),
        }),
        ...refreshColumns([...baseColumnsOf(model, cardId), column]),
      ]),

    SucceededRenameCard: ({ opId, title }) =>
      handleWrite(model, 'PendingRename', opId, ({ cardId }) => {
        const key = `rename:${cardId}`
        return [
          isSuperseded(model, key, opId)
            ? keepModel
            : modifyBaseCards(cards =>
                modifyCard(cards, cardId, card =>
                  modifyFields(card, { title: () => title }),
                ),
              ),
          recordConfirmation(key, opId),
          noteConfirmedInColumns(baseColumnsOf(model, cardId), opId),
        ]
      }),

    FailedRenameCard: ({ opId, error }) =>
      handleWrite(model, 'PendingRename', opId, ({ cardId }) => [
        modifySelectedCard(cardId, selected =>
          modifyFields(selected, { maybeRenameError: () => Option.some(error) }),
        ),
        ...refreshColumns(baseColumnsOf(model, cardId)),
      ]),

    SucceededAddCard: ({ opId, id, title }) =>
      handleWrite(model, 'PendingAddCard', opId, () => [
        modifyBaseCards(cards =>
          appendCard(cards, 'todo', { id, title, done: 0, total: 0 }),
        ),
        noteConfirmedInColumns(['todo'], opId),
      ]),

    FailedAddCard: ({ opId, error }) =>
      handleWrite(model, 'PendingAddCard', opId, () => [
        stepModel => ({
          model: modifyFields(stepModel, {
            maybeAddError: () => Option.some(error),
          }),
        }),
        refreshColumn('todo'),
      ]),

    SucceededArchiveCard: ({ opId }) =>
      handleWrite(model, 'PendingArchive', opId, ({ cardId }) => [
        modifyBaseCards(cards => removeCard(cards, cardId)),
        noteConfirmedInColumns(baseColumnsOf(model, cardId), opId),
      ]),

    FailedArchiveCard: ({ opId, error }) =>
      handleWrite(model, 'PendingArchive', opId, ({ cardId }) => [
        stepModel => ({
          model: modifyFields(stepModel, {
            maybeArchiveError: () => Option.some(error),
          }),
        }),
        ...refreshColumns(baseColumnsOf(model, cardId)),
      ]),

    SucceededToggleItem: ({ opId, done }) =>
      handleWrite(model, 'PendingToggle', opId, toggle => {
        const key = `toggle:${toggle.cardId}:${toggle.itemId}`
        const doneDelta = Option.match(
          Option.flatMap(baseItems(model, toggle.cardId), items =>
            Array.findFirst(items, item => item.id === toggle.itemId),
          ),
          {
            onNone: () => (done ? 1 : 0) - (toggle.done ? 0 : 1),
            onSome: item => (done ? 1 : 0) - (item.done ? 1 : 0),
          },
        )
        return [
          isSuperseded(model, key, opId)
            ? keepModel
            : Update.combine([
                modifyBaseCards(cards =>
                  modifyCard(cards, toggle.cardId, card =>
                    modifyFields(card, { done: count => count + doneDelta }),
                  ),
                ),
                modifyBaseItems(toggle.cardId, items =>
                  Array.map(items, item =>
                    item.id === toggle.itemId
                      ? modifyFields(item, { done: () => done })
                      : item,
                  ),
                ),
              ]),
          recordConfirmation(key, opId),
          noteConfirmedInColumns(baseColumnsOf(model, toggle.cardId), opId),
          noteChecklistConfirmed(toggle.cardId, opId),
        ]
      }),

    FailedToggleItem: ({ opId, error }) =>
      handleWrite(model, 'PendingToggle', opId, ({ cardId }) => [
        modifySelectedCard(cardId, selected =>
          modifyFields(selected, { maybeItemError: () => Option.some(error) }),
        ),
        refreshChecklist(cardId),
        ...refreshColumns(baseColumnsOf(model, cardId)),
      ]),

    SucceededAddItem: ({ opId, item }) =>
      handleWrite(model, 'PendingAddItem', opId, ({ cardId }) => {
        const isAlreadyListed = Option.match(baseItems(model, cardId), {
          onNone: () => false,
          onSome: items => Array.some(items, existing => existing.id === item.id),
        })
        return [
          isAlreadyListed
            ? keepModel
            : Update.combine([
                modifyBaseCards(cards =>
                  modifyCard(cards, cardId, card =>
                    modifyFields(card, {
                      total: count => count + 1,
                      done: count => count + (item.done ? 1 : 0),
                    }),
                  ),
                ),
                modifyBaseItems(cardId, items => Array.append(items, item)),
              ]),
          noteConfirmedInColumns(baseColumnsOf(model, cardId), opId),
          noteChecklistConfirmed(cardId, opId),
        ]
      }),

    FailedAddItem: ({ opId, error }) =>
      handleWrite(model, 'PendingAddItem', opId, ({ cardId }) => [
        modifySelectedCard(cardId, selected =>
          modifyFields(selected, { maybeItemError: () => Option.some(error) }),
        ),
        refreshChecklist(cardId),
        ...refreshColumns(baseColumnsOf(model, cardId)),
      ]),
  })

// INIT

const emptySlot: ColumnSlot = {
  state: ColumnState.ColumnLoading(),
  requestId: -1,
  lastConfirmedOpId: -1,
}

export const init = (): UpdateReturn =>
  Update.combine(
    {
      columns: { todo: emptySlot, doing: emptySlot, done: emptySlot },
      pending: [],
      confirmations: [],
      nextId: 0,
      newCardInput: '',
      maybeMoveError: Option.none(),
      maybeAddError: Option.none(),
      maybeArchiveError: Option.none(),
      selection: Selection.NoSelection(),
    },
    Array.map(COLUMNS, loadColumn),
  )

// VIEW

const testId = (h: HtmlBuilder<Message>, id: string) =>
  h.DataAttribute('testid', id)

const errorLine = (
  h: HtmlBuilder<Message>,
  id: string,
  prefix: string,
  maybeError: Option.Option<string>,
): Html =>
  Option.match(maybeError, {
    onNone: () => h.empty,
    onSome: error =>
      h.p([testId(h, id), h.Class('error'), h.Role('alert')], [
        `${prefix}: ${error}`,
      ]),
  })

const moveButton = (
  h: HtmlBuilder<Message>,
  cardId: number,
  direction: Direction,
  label: string,
  description: string,
  isDisabled: boolean,
): Html =>
  h.button(
    [
      h.Type('button'),
      testId(h, direction),
      h.Class('move'),
      h.AriaLabel(`${description} #${cardId}`),
      h.Title(description),
      h.Disabled(isDisabled),
      h.OnClick(Message.ClickedMove({ cardId, direction })),
    ],
    [label],
  )

const cardRowView = (
  h: HtmlBuilder<Message>,
  cards: CardsByColumn,
  column: Column,
  card: Card,
  index: number,
  columnLength: number,
  selectedCardId: Option.Option<number>,
): Html => {
  const isSelected = Option.match(selectedCardId, {
    onNone: () => false,
    onSome: cardId => cardId === card.id,
  })
  const doingFull = isDoingFull(cards)
  const leftButton = Option.match(neighbourColumn(column, -1), {
    onNone: () => h.empty,
    onSome: target =>
      moveButton(
        h,
        card.id,
        'left',
        '←',
        `Move to ${columnName(target)}`,
        target === 'doing' ? doingFull : Option.isNone(cards[target]),
      ),
  })
  const rightButton = Option.match(neighbourColumn(column, 1), {
    onNone: () => h.empty,
    onSome: target =>
      moveButton(
        h,
        card.id,
        'right',
        '→',
        `Move to ${columnName(target)}`,
        target === 'doing' ? doingFull : Option.isNone(cards[target]),
      ),
  })
  return h.keyed('li')(
    `card-${card.id}`,
    [h.Class(isSelected ? 'card-row selected' : 'card-row')],
    [
      h.button(
        [
          h.Type('button'),
          testId(h, 'card'),
          h.Class('card'),
          h.AriaPressed(isSelected ? 'true' : 'false'),
          h.OnClick(Message.ClickedCard({ cardId: card.id })),
        ],
        [`#${card.id} ${card.title} · ${card.done}/${card.total}`],
      ),
      h.div(
        [h.Class('moves')],
        [
          leftButton,
          index > 0
            ? moveButton(h, card.id, 'up', '↑', 'Move up', false)
            : h.empty,
          index < columnLength - 1
            ? moveButton(h, card.id, 'down', '↓', 'Move down', false)
            : h.empty,
          rightButton,
        ],
      ),
    ],
  )
}

const addingCardView = (h: HtmlBuilder<Message>, adding: AddingCard): Html =>
  h.keyed('li')(
    `adding-${adding.opId}`,
    [h.Class('card-row adding')],
    [
      h.div(
        [testId(h, 'card'), h.Class('card'), h.AriaBusy(true)],
        [`${adding.title} (adding…)`],
      ),
    ],
  )

const columnHeading = (
  model: Model,
  cards: CardsByColumn,
  column: Column,
  addingCount: number,
): string =>
  Option.match(cards[column], {
    onNone: () => columnName(column),
    onSome: shown =>
      `${columnName(column)} (${shown.length + (column === 'todo' ? addingCount : 0)})`,
  })

const columnView = (
  model: Model,
  cards: CardsByColumn,
  adding: ReadonlyArray<AddingCard>,
  column: Column,
  h: HtmlBuilder<Message>,
): Html => {
  const selectedCardId = Selection.match(model.selection, {
    NoSelection: () => Option.none<number>(),
    Selected: ({ cardId }) => Option.some(cardId),
  })
  const body = ColumnState.match(model.columns[column].state, {
    ColumnLoading: () => h.p([h.Class('status'), h.AriaLive('polite')], ['loading']),
    ColumnFailed: ({ error }) =>
      h.div(
        [h.Class('status')],
        [
          h.p([h.Class('error'), h.Role('alert')], [`error: ${error}`]),
          h.button(
            [
              h.Type('button'),
              testId(h, `retry-${column}`),
              h.OnClick(Message.ClickedRetry({ column })),
            ],
            ['Retry'],
          ),
        ],
      ),
    ColumnLoaded: () =>
      Option.match(cards[column], {
        onNone: () => h.empty,
        onSome: shown =>
          h.ul(
            [h.Class('cards')],
            [
              ...Array.map(shown, (card, index) =>
                cardRowView(
                  h,
                  cards,
                  column,
                  card,
                  index,
                  shown.length,
                  selectedCardId,
                ),
              ),
              ...(column === 'todo'
                ? Array.map(adding, addingCard => addingCardView(h, addingCard))
                : []),
            ],
          ),
      }),
  })
  const addForm =
    column === 'todo'
      ? [
          h.form(
            [h.Class('add-card'), h.OnSubmit(Message.ClickedAddCard())],
            [
              h.input([
                h.Type('text'),
                testId(h, 'new-card'),
                h.AriaLabel('New card title'),
                h.Placeholder('New card title'),
                h.Value(model.newCardInput),
                h.OnInput(value => Message.UpdatedNewCardInput({ value })),
              ]),
              h.button(
                [
                  h.Type('submit'),
                  testId(h, 'add-card'),
                  h.Disabled(Option.isNone(cards.todo)),
                ],
                ['Add card'],
              ),
            ],
          ),
          errorLine(h, 'add-error', 'add error', model.maybeAddError),
        ]
      : []
  return h.section(
    [testId(h, `col-${column}`), h.Class(`column column-${column}`)],
    [
      h.h2([testId(h, `head-${column}`)], [
        columnHeading(model, cards, column, column === 'todo' ? adding.length : 0),
      ]),
      body,
      ...addForm,
    ],
  )
}

const checklistView = (
  selected: Selected,
  maybeChecklist: Option.Option<ShownChecklist>,
  h: HtmlBuilder<Message>,
): Html =>
  h.div(
    [testId(h, 'checklist'), h.Class('checklist')],
    ChecklistState.match(selected.checklist, {
      ChecklistLoading: () => [h.p([h.Class('status')], ['loading checklist'])],
      ChecklistFailed: ({ error }) => [
        h.p([h.Class('error'), h.Role('alert')], [`checklist error: ${error}`]),
      ],
      ChecklistLoaded: () =>
        Option.match(maybeChecklist, {
          onNone: () => [],
          onSome: ({ items, adding }) => [
            h.ul(
              [h.Class('items')],
              [
                ...Array.map(items, item =>
                  h.keyed('li')(
                    `item-${item.id}`,
                    [h.Class('item-row')],
                    [
                      h.span([testId(h, 'item')], [
                        `${item.done ? '[x]' : '[ ]'} ${item.text}`,
                      ]),
                      h.button(
                        [
                          h.Type('button'),
                          testId(h, 'toggle'),
                          h.AriaLabel(
                            `Mark ${item.text} as ${item.done ? 'not done' : 'done'}`,
                          ),
                          h.OnClick(Message.ClickedToggle({ itemId: item.id })),
                        ],
                        ['toggle'],
                      ),
                    ],
                  ),
                ),
                ...Array.map(adding, addingItem =>
                  h.keyed('li')(
                    `adding-item-${addingItem.opId}`,
                    [h.Class('item-row adding')],
                    [
                      h.span([testId(h, 'item'), h.AriaBusy(true)], [
                        `[ ] ${addingItem.text} (adding…)`,
                      ]),
                    ],
                  ),
                ),
              ],
            ),
            h.p([testId(h, 'progress')], [
              `${countDone(items)}/${items.length + adding.length} done`,
            ]),
          ],
        }),
    }),
  )

const detailView = (
  model: Model,
  cards: CardsByColumn,
  h: HtmlBuilder<Message>,
): Html => {
  const maybeShown = Option.flatMap(selectedOnBoard(model), selected =>
    Option.map(findCard(cards, selected.cardId), position => ({
      selected,
      position,
    })),
  )
  return h.aside(
    [testId(h, 'detail'), h.Class('detail'), h.AriaLabel('Card detail')],
    Option.match(maybeShown, {
      onNone: () => [h.p([h.Class('status')], ['select a card'])],
      onSome: ({ selected, position }) => [
        h.h2([], [`#${position.card.id} ${position.card.title}`]),
        h.p([h.Class('where')], [`in ${columnName(position.column)}`]),
        h.form(
          [h.Class('rename'), h.OnSubmit(Message.ClickedRename())],
          [
            h.input([
              h.Type('text'),
              testId(h, 'title-input'),
              h.AriaLabel('New title'),
              h.Placeholder('New title'),
              h.Value(selected.titleInput),
              h.OnInput(value => Message.UpdatedTitleInput({ value })),
            ]),
            h.button([h.Type('submit'), testId(h, 'rename')], ['Rename']),
          ],
        ),
        errorLine(h, 'rename-error', 'rename error', selected.maybeRenameError),
        h.button(
          [
            h.Type('button'),
            testId(h, 'archive'),
            h.OnClick(Message.ClickedArchive()),
          ],
          ['Archive'],
        ),
        h.h3([], ['Checklist']),
        checklistView(selected, shownChecklist(model), h),
        h.form(
          [h.Class('add-item'), h.OnSubmit(Message.ClickedAddItem())],
          [
            h.input([
              h.Type('text'),
              testId(h, 'item-input'),
              h.AriaLabel('New checklist item'),
              h.Placeholder('New item'),
              h.Value(selected.itemInput),
              h.OnInput(value => Message.UpdatedItemInput({ value })),
            ]),
            h.button(
              [
                h.Type('submit'),
                testId(h, 'add-item'),
                h.Disabled(Option.isNone(baseItems(model, selected.cardId))),
              ],
              ['Add item'],
            ),
          ],
        ),
        errorLine(h, 'item-error', 'item error', selected.maybeItemError),
      ],
    }),
  )
}

export const view = Submodel.defineView<Model, Message>((model, h): Html => {
  const cards = shownCards(model)
  const adding = addingCards(model)
  return h.div(
    [h.Class('board-page')],
    [
      errorLine(h, 'move-error', 'move error', model.maybeMoveError),
      errorLine(h, 'archive-error', 'archive error', model.maybeArchiveError),
      h.div(
        [h.Class('board')],
        [
          h.div(
            [h.Class('columns')],
            Array.map(COLUMNS, column =>
              columnView(model, cards, adding, column, h),
            ),
          ),
          detailView(model, cards, h),
        ],
      ),
    ],
  )
})
