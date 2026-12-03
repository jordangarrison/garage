import * as Layer from 'effect/Layer'

import {
  DeleteChecklistCommand,
  DeleteMemberCommand,
  DisconnectSourceCommand,
  HubQueriesLayer,
  SaveChecklistCommand,
  SaveMemberCommand,
  ToggleChecklistCheckCommand,
  TriggerSyncCommand,
  UpdateHubSettingsCommand,
  UpdateSourceCommand,
} from './api.js'
import { CreateEventCommand, DeleteEventCommand, UpdateEventCommand } from './components/EventModal.js'
import { SaveDayNoteCommand } from './components/InkScratchpad.js'
import { InvalidateHubQueries } from './live-sync.js'

export const AppServicesLayer = Layer.mergeAll(
  HubQueriesLayer,
  InvalidateHubQueries.layer,
  SaveDayNoteCommand.layer,
  CreateEventCommand.layer,
  UpdateEventCommand.layer,
  DeleteEventCommand.layer,
  TriggerSyncCommand.layer,
  UpdateSourceCommand.layer,
  DisconnectSourceCommand.layer,
  SaveChecklistCommand.layer,
  DeleteChecklistCommand.layer,
  ToggleChecklistCheckCommand.layer,
  SaveMemberCommand.layer,
  DeleteMemberCommand.layer,
  UpdateHubSettingsCommand.layer
)
