import { CalendarMember, demoMembers } from '@garage/calendar'
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as SecureRandom from 'effect/crypto/SecureRandom'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as SqlClient from 'effect/sql/SqlClient'
import * as Str from 'effect/String'

import { HouseholdNotFoundError, HouseholdRepoError, HouseholdValidationError } from './errors.js'
import { defaultHubSettings, HubSettings, MemberWrite } from './household-schema.js'

const Flag = Schema.Literals([0, 1])
const SettingsRows = Schema.Array(
  HubSettings.mapFields((fields) => ({
    ...fields,
    defaultEink: Flag,
    showPinnedNote: Flag,
    showRemindersOnBoard: Flag,
  }))
)
const MemberRows = Schema.Array(CalendarMember)
const storageError = (operation: string) => HouseholdRepoError.make({ message: `Could not ${operation}` })

export class HouseholdRepo extends Context.Service<HouseholdRepo>()('@garage/hub-server/household/HouseholdRepo', {
  make: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const random = yield* SecureRandom.SecureRandom

    yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`CREATE TABLE IF NOT EXISTS household_members (
        id TEXT PRIMARY KEY NOT NULL,
        display_name TEXT NOT NULL,
        color_token TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      )`
          yield* sql`CREATE TABLE IF NOT EXISTS hub_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        hub_title TEXT NOT NULL,
        clock_format TEXT NOT NULL CHECK (clock_format IN ('12h', '24h')),
        default_eink INTEGER NOT NULL CHECK (default_eink IN (0, 1)),
        show_pinned_note INTEGER NOT NULL CHECK (show_pinned_note IN (0, 1)),
        show_reminders_on_board INTEGER NOT NULL CHECK (show_reminders_on_board IN (0, 1)),
        timezone TEXT NOT NULL DEFAULT 'local',
        theme_preset TEXT NOT NULL DEFAULT 'system',
        custom_bg_hex TEXT,
        custom_accent_hex TEXT
      )`
          const columns = yield* sql`PRAGMA table_info(hub_settings)`
          const hasColumn = (name: string) => Arr.some(columns, (column) => column.name === name)
          if (!hasColumn('timezone')) {
            yield* sql`ALTER TABLE hub_settings ADD COLUMN timezone TEXT NOT NULL DEFAULT 'local'`
          }
          if (!hasColumn('theme_preset')) {
            yield* sql`ALTER TABLE hub_settings ADD COLUMN theme_preset TEXT NOT NULL DEFAULT 'system'`
          }
          if (!hasColumn('custom_bg_hex')) {
            yield* sql`ALTER TABLE hub_settings ADD COLUMN custom_bg_hex TEXT`
          }
          if (!hasColumn('custom_accent_hex')) {
            yield* sql`ALTER TABLE hub_settings ADD COLUMN custom_accent_hex TEXT`
          }
        })
      )
      .pipe(Effect.mapError(() => storageError('create household tables')))

    const listMembers = Effect.fn('hub.household.listMembers')(() =>
      sql`SELECT id, display_name AS displayName, color_token AS colorToken
        FROM household_members ORDER BY sort_order, id`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(MemberRows)),
        Effect.mapError(() => storageError('list family members'))
      )
    )

    const saveMember = Effect.fn('hub.household.saveMember')(function* (input: typeof MemberWrite.Type) {
      const write = { ...input, displayName: Str.trim(input.displayName) }
      if (!Schema.is(MemberWrite)(write)) {
        return yield* HouseholdValidationError.make({ message: 'Enter a name and choose a color.' })
      }
      const { id: requestedId, displayName, colorToken } = write
      const id = requestedId === undefined ? yield* random.uuidV4() : requestedId
      yield* sql`INSERT INTO household_members (id, display_name, color_token, sort_order)
        VALUES (${id}, ${displayName}, ${colorToken}, (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM household_members))
        ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name, color_token = excluded.color_token`.pipe(
        Effect.mapError(() => storageError('save family member'))
      )
      return { id, displayName, colorToken }
    })

    const deleteMember = Effect.fn('hub.household.deleteMember')(function* (id: string) {
      const [removed] = yield* sql`DELETE FROM household_members WHERE id = ${id} RETURNING id`.pipe(
        Effect.mapError(() => storageError('delete family member'))
      )
      if (removed === undefined) {
        return yield* HouseholdNotFoundError.make({ message: 'Family member not found' })
      }
    })

    const getSettings = Effect.fn('hub.household.getSettings')(function* () {
      const [row] = yield* sql`SELECT hub_title AS hubTitle, clock_format AS clockFormat, default_eink AS defaultEink,
        show_pinned_note AS showPinnedNote, show_reminders_on_board AS showRemindersOnBoard,
        timezone, theme_preset AS themePreset, custom_bg_hex AS customBgHex, custom_accent_hex AS customAccentHex
        FROM hub_settings WHERE id = 1`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(SettingsRows)),
        Effect.mapError(() => storageError('read hub settings'))
      )
      return row === undefined
        ? defaultHubSettings
        : {
            ...row,
            defaultEink: row.defaultEink === 1,
            showPinnedNote: row.showPinnedNote === 1,
            showRemindersOnBoard: row.showRemindersOnBoard === 1,
          }
    })

    const updateSettings = Effect.fn('hub.household.updateSettings')(function* (input: HubSettings) {
      const settings = { ...input, hubTitle: Str.trim(input.hubTitle) }
      if (!Schema.is(HubSettings)(settings)) {
        return yield* HouseholdValidationError.make({ message: 'Enter a title and valid display settings.' })
      }
      yield* sql`INSERT INTO hub_settings (
          id, hub_title, clock_format, default_eink, show_pinned_note, show_reminders_on_board,
          timezone, theme_preset, custom_bg_hex, custom_accent_hex)
        VALUES (1, ${settings.hubTitle}, ${settings.clockFormat}, ${settings.defaultEink ? 1 : 0},
          ${settings.showPinnedNote ? 1 : 0}, ${settings.showRemindersOnBoard ? 1 : 0},
          ${settings.timezone}, ${settings.themePreset}, ${settings.customBgHex}, ${settings.customAccentHex})
        ON CONFLICT (id) DO UPDATE SET hub_title = excluded.hub_title, clock_format = excluded.clock_format,
          default_eink = excluded.default_eink, show_pinned_note = excluded.show_pinned_note,
          show_reminders_on_board = excluded.show_reminders_on_board, timezone = excluded.timezone,
          theme_preset = excluded.theme_preset, custom_bg_hex = excluded.custom_bg_hex,
          custom_accent_hex = excluded.custom_accent_hex`.pipe(Effect.mapError(() => storageError('save hub settings')))
      return settings
    })

    const seedDemo = Effect.fn('hub.household.seedDemo')(() =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const [existing] = yield* sql`SELECT id FROM household_members LIMIT 1`
            if (existing !== undefined) {
              return
            }
            yield* Effect.forEach(
              demoMembers,
              (member, index) =>
                sql`INSERT INTO household_members (id, display_name, color_token, sort_order)
            VALUES (${member.id}, ${member.displayName}, ${member.colorToken}, ${index})`,
              { concurrency: 1, discard: true }
            )
          })
        )
        .pipe(Effect.mapError(() => storageError('seed demo family members')))
    )

    return { listMembers, saveMember, deleteMember, getSettings, updateSettings, seedDemo }
  }),
}) {
  static readonly layer = Layer.effect(this, this.make)
}

export const seedDemoHousehold = Effect.fn('hub.seedDemoHousehold')(function* () {
  const repo = yield* HouseholdRepo
  yield* repo.seedDemo()
})
