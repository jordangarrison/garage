import * as Layer from 'effect/Layer'

import { HubQueriesLayer } from './api.js'
import { CreateEventCommand, DeleteEventCommand, UpdateEventCommand } from './components/EventModal.js'
import { SaveDayNoteCommand } from './components/InkScratchpad.js'
import { TriggerSyncCommand } from './pages/CalendarPage.js'

export const AppServicesLayer = Layer.mergeAll(
  HubQueriesLayer,
  SaveDayNoteCommand.layer,
  CreateEventCommand.layer,
  UpdateEventCommand.layer,
  DeleteEventCommand.layer,
  TriggerSyncCommand.layer
)
