import * as Layer from 'effect/Layer'

import { DeleteChecklistCommand, HubQueriesLayer, SaveChecklistCommand, ToggleChecklistCheckCommand } from './api.js'
import { CreateEventCommand, DeleteEventCommand, UpdateEventCommand } from './components/EventModal.js'
import { SaveDayNoteCommand } from './components/InkScratchpad.js'
import { InvalidateHubQueries } from './live-sync.js'
import { TriggerSyncCommand } from './pages/CalendarPage.js'

export const AppServicesLayer = Layer.mergeAll(
  HubQueriesLayer,
  InvalidateHubQueries.layer,
  SaveDayNoteCommand.layer,
  CreateEventCommand.layer,
  UpdateEventCommand.layer,
  DeleteEventCommand.layer,
  TriggerSyncCommand.layer,
  SaveChecklistCommand.layer,
  DeleteChecklistCommand.layer,
  ToggleChecklistCheckCommand.layer
)
